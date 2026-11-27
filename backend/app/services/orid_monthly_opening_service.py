from __future__ import annotations

import re
from datetime import date, datetime
from typing import Dict, Optional

from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

from app.models.orid_monthly_opening import OridMonthlyOpening
from app.schemas.monthly_summary import (
    MonthlyByproductRatesSaveIn,
    MonthlyOpeningOut,
    MonthlyOpeningSaveIn,
    MonthlyPnlOut,
    MonthlyStockOpeningOut,
)

ORID_DHALL_STOCK_GROUP = "Orid Dhall"
_BAG_KG = 50.0
_ITEM_KG = re.compile(r"(\d+(?:\.\d+)?)\s*kgs?\b", re.IGNORECASE)


def _get_row(db: Session, *, year: int, month: int) -> Optional[OridMonthlyOpening]:
    return (
        db.query(OridMonthlyOpening)
        .filter(OridMonthlyOpening.year == year, OridMonthlyOpening.month == month)
        .first()
    )


def _get_or_create_row(db: Session, *, year: int, month: int) -> OridMonthlyOpening:
    row = _get_row(db, year=year, month=month)
    if row is None:
        row = OridMonthlyOpening(year=year, month=month)
        db.add(row)
    return row


def get_opening(db: Session, *, year: int, month: int) -> MonthlyOpeningOut:
    row = _get_row(db, year=year, month=month)
    return MonthlyOpeningOut(
        year=year,
        month=month,
        opening_qty=row.opening_qty if row else None,
        opening_rate=row.opening_rate if row else None,
        split_rate=row.split_rate if row else None,
        rejection_rate=row.rejection_rate if row else None,
        husk_rate=row.husk_rate if row else None,
    )


def save_opening(
    db: Session,
    payload: MonthlyOpeningSaveIn,
    *,
    updated_by: Optional[int] = None,
) -> MonthlyOpeningOut:
    row = _get_or_create_row(db, year=payload.year, month=payload.month)
    row.opening_qty = payload.opening_qty
    row.opening_rate = payload.opening_rate
    row.updated_by = updated_by
    db.commit()
    return get_opening(db, year=payload.year, month=payload.month)


def save_byproduct_rates(
    db: Session,
    payload: MonthlyByproductRatesSaveIn,
    *,
    updated_by: Optional[int] = None,
) -> MonthlyOpeningOut:
    """Save Production by-product rate overrides; leaves opening stock untouched."""
    row = _get_or_create_row(db, year=payload.year, month=payload.month)
    row.split_rate = payload.split_rate
    row.rejection_rate = payload.rejection_rate
    row.husk_rate = payload.husk_rate
    row.updated_by = updated_by
    db.commit()
    return get_opening(db, year=payload.year, month=payload.month)


def _kg_per_bag(stock_item: str) -> float:
    match = _ITEM_KG.search(stock_item or "")
    return float(match.group(1)) if match else _BAG_KG


def stock_group_opening(
    db: Session,
    *,
    year: int,
    month: int,
    stock_group: str = ORID_DHALL_STOCK_GROUP,
) -> Optional[MonthlyStockOpeningOut]:
    """Stock on the 1st of the month for every item in the group, from tallysync_stockregister.

    Per item: the running closing on the last voucher day before the 1st (Tally puts
    closing only on the day's last line), else the books Opening Balance line.
    Qty is converted to 50kg bag equivalents by the kg in the item name.
    Returns None when the register has nothing on or before the 1st.
    """
    as_of = date(year, month, 1)
    rows = db.execute(
        text(
            """
            SELECT stock_item, voucher_date, line_no, particulars,
                   inward_qty, inward_value, closing_qty, closing_value
            FROM tallysync_stockregister
            WHERE stock_group = :grp
              AND voucher_date <= :as_of
              AND (
                    (particulars = 'Opening Balance')
                 OR (voucher_date < :as_of AND closing_qty IS NOT NULL)
              )
            ORDER BY stock_item, voucher_date, line_no
            """
        ),
        {"grp": stock_group, "as_of": as_of},
    ).fetchall()
    if not rows:
        return None

    latest: Dict[str, tuple[float, float]] = {}
    for row in rows:
        if row.particulars == "Opening Balance":
            if row.stock_item in latest:
                continue
            qty, value = row.inward_qty, row.inward_value
        else:
            qty, value = row.closing_qty, row.closing_value
        qty = float(qty or 0)
        # Register values are unsigned; keep the sign of the quantity (negative stock).
        value = abs(float(value or 0)) * (-1 if qty < 0 else 1)
        latest[row.stock_item] = (qty, value)

    bags = sum(qty * _kg_per_bag(item) / _BAG_KG for item, (qty, _) in latest.items())
    value = sum(v for _, v in latest.values())
    quintals = bags * _BAG_KG / 100
    return MonthlyStockOpeningOut(
        as_of=as_of,
        qty=round(bags, 2),
        value=round(value, 2),
        rate=round(value / quintals, 2) if quintals else None,
    )


PNL_DIRECT_EXPENSES = "Direct Expenses"
PNL_DIRECT_INCOMES = "Direct Incomes"
PNL_INDIRECT_EXPENSES = "Indirect Expenses"
# Indirect Expenses ledgers left out of the Monthly Summary cost.
PNL_INDIRECT_EXCLUDED_LEDGERS = ("Packing Materials",)


def month_pnl(db: Session, *, year: int, month: int) -> Optional[MonthlyPnlOut]:
    """Direct Expenses, Discount on Purchase and Indirect Expenses for the month.

    TallySync stores one tallysync_pnl row set per month, starting on the 1st
    (month-to-date for the current month): group rows have parent_group NULL,
    ledger rows carry their group in parent_group. Indirect Expenses excludes
    the PNL_INDIRECT_EXCLUDED_LEDGERS ledgers (e.g. Packing Materials).
    """
    start = datetime(year, month, 1)
    rows = db.execute(
        text(
            """
            SELECT period_to, account, amount, parent_group
            FROM tallysync_pnl
            WHERE period_from = :start
              AND (
                    (parent_group IS NULL AND account IN (:exp, :inc, :ind))
                 OR (parent_group = :ind AND account IN :excluded)
              )
            """
        ).bindparams(bindparam("excluded", expanding=True)),
        {
            "start": start,
            "exp": PNL_DIRECT_EXPENSES,
            "inc": PNL_DIRECT_INCOMES,
            "ind": PNL_INDIRECT_EXPENSES,
            "excluded": list(PNL_INDIRECT_EXCLUDED_LEDGERS),
        },
    ).fetchall()
    if not rows:
        return None

    groups = {row.account: row.amount for row in rows if row.parent_group is None}
    excluded = sum(abs(float(row.amount or 0)) for row in rows if row.parent_group is not None)
    period_to = max(row.period_to for row in rows if row.period_to is not None)
    indirect = abs(float(groups.get(PNL_INDIRECT_EXPENSES) or 0)) - excluded

    return MonthlyPnlOut(
        direct_expenses=round(abs(float(groups.get(PNL_DIRECT_EXPENSES) or 0)), 2),
        discount_on_purchase=round(abs(float(groups.get(PNL_DIRECT_INCOMES) or 0)), 2),
        indirect_expenses=round(indirect, 2),
        indirect_excluded=round(excluded, 2),
        period_from=start.date(),
        period_to=period_to.date() if period_to else None,
    )
