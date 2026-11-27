from datetime import date
from typing import List, Optional

from pydantic import BaseModel, Field


class MonthlyOridProductionOut(BaseModel):
    """Closed Orid productions clubbed for one calendar month."""

    lot_count: int = 0
    orid_raw_qty: Optional[float] = None
    orid_raw_pct: Optional[float] = None
    orid_raw_value: Optional[float] = None
    orid_raw_rate: Optional[float] = None
    orid_dhall_qty: Optional[float] = None
    orid_dhall_pct: Optional[float] = None
    orid_dhall_value: Optional[float] = None
    orid_dhall_rate: Optional[float] = None
    orid_dhall_split_qty: Optional[float] = None
    orid_dhall_split_pct: Optional[float] = None
    orid_dhall_split_value: Optional[float] = None
    orid_dhall_split_rate: Optional[float] = None
    orid_rejection_qty: Optional[float] = None
    orid_rejection_pct: Optional[float] = None
    orid_rejection_value: Optional[float] = None
    orid_rejection_rate: Optional[float] = None
    orid_husk_qty: Optional[float] = None
    orid_husk_pct: Optional[float] = None
    orid_husk_value: Optional[float] = None
    orid_husk_rate: Optional[float] = None
    overall_qty: Optional[float] = None
    overall_pct: Optional[float] = None
    overall_value: Optional[float] = None
    overall_rate: Optional[float] = None
    purchase_orid_dhall_qty: Optional[float] = None
    purchase_orid_dhall_rate: Optional[float] = None
    purchase_orid_dhall_value: Optional[float] = None
    purchase_orid_dhall_split_qty: Optional[float] = None
    purchase_orid_dhall_split_rate: Optional[float] = None
    purchase_orid_dhall_split_value: Optional[float] = None
    sales_orid_dhall_qty: Optional[float] = None
    sales_orid_dhall_rate: Optional[float] = None
    sales_orid_dhall_value: Optional[float] = None
    sales_orid_dhall_split_qty: Optional[float] = None
    sales_orid_dhall_split_rate: Optional[float] = None
    sales_orid_dhall_split_value: Optional[float] = None
    sales_orid_rejection_qty: Optional[float] = None
    sales_orid_rejection_rate: Optional[float] = None
    sales_orid_rejection_value: Optional[float] = None
    # Before the allocated invoice discount.
    sales_orid_dhall_gross_rate: Optional[float] = None
    sales_orid_dhall_gross_value: Optional[float] = None
    sales_orid_dhall_split_gross_rate: Optional[float] = None
    sales_orid_dhall_split_gross_value: Optional[float] = None
    sales_orid_rejection_gross_rate: Optional[float] = None
    sales_orid_rejection_gross_value: Optional[float] = None


class MonthlyOpeningOut(BaseModel):
    """Manual Orid Dhall opening stock: 50kg bags, rate per quintal."""

    year: int
    month: int = Field(ge=1, le=12)
    opening_qty: Optional[float] = None
    opening_rate: Optional[float] = None
    # By-product rate overrides (per quintal); None = use the month's lot rate.
    split_rate: Optional[float] = None
    rejection_rate: Optional[float] = None
    husk_rate: Optional[float] = None


class MonthlyOpeningSaveIn(BaseModel):
    year: int = Field(ge=2000, le=2100)
    month: int = Field(ge=1, le=12)
    opening_qty: Optional[float] = None
    opening_rate: Optional[float] = None


class MonthlyByproductRatesSaveIn(BaseModel):
    year: int = Field(ge=2000, le=2100)
    month: int = Field(ge=1, le=12)
    split_rate: Optional[float] = Field(default=None, ge=0)
    rejection_rate: Optional[float] = Field(default=None, ge=0)
    husk_rate: Optional[float] = Field(default=None, ge=0)


class MonthlyStockOpeningOut(BaseModel):
    """Orid Dhall stock group opening from tallysync_stockregister (50kg bag equivalents)."""

    as_of: date
    qty: Optional[float] = None
    value: Optional[float] = None
    rate: Optional[float] = None


class MonthlyPnlOut(BaseModel):
    """Tally P&L group totals for the month (tallysync_pnl), positive rupees."""

    direct_expenses: Optional[float] = None
    # Direct Incomes group; its only ledger is Discount on Purchase.
    discount_on_purchase: Optional[float] = None
    # Indirect Expenses group less excluded ledgers (Packing Materials).
    indirect_expenses: Optional[float] = None
    indirect_excluded: Optional[float] = None
    period_from: Optional[date] = None
    period_to: Optional[date] = None


class MonthlyTradeLineOut(BaseModel):
    """Purchase or sales total for one stock group: 50kg bags, rate per quintal."""

    qty: Optional[float] = None
    rate: Optional[float] = None
    value: Optional[float] = None
    gross_rate: Optional[float] = None
    gross_value: Optional[float] = None


class MonthlyTradeGroupOut(BaseModel):
    """Traded stock group (Moong Dhall, Toor Dhall): opening, purchase, sales."""

    stock_group: str
    opening: Optional[MonthlyStockOpeningOut] = None
    purchase: MonthlyTradeLineOut
    sales: MonthlyTradeLineOut


class MonthlySummaryOut(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    orid_production: MonthlyOridProductionOut
    opening: MonthlyOpeningOut
    orid_dhall_opening: Optional[MonthlyStockOpeningOut] = None
    pnl: Optional[MonthlyPnlOut] = None
    trade_groups: List[MonthlyTradeGroupOut] = Field(default_factory=list)


class MonthlyRateGroupOut(BaseModel):
    """Trade lines for one month grouped by Tally line rate."""

    line_rate: Optional[float] = None
    lines: int = 0
    invoices: int = 0
    bags: float = 0
    quintal: float = 0
    gross_value: float = 0
    gross_rate: Optional[float] = None
    discount: float = 0
    value: float = 0
    rate: Optional[float] = None


class MonthlyRateGroupsOut(BaseModel):
    kind: str
    stock_groups: List[str]
    items: List[MonthlyRateGroupOut] = Field(default_factory=list)
