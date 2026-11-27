from typing import List, Literal

from fastapi import APIRouter, Query

from app.core.deps import CurrentUser, DbSession
from app.schemas.monthly_summary import (
    MonthlyByproductRatesSaveIn,
    MonthlyOpeningOut,
    MonthlyOpeningSaveIn,
    MonthlyOridProductionOut,
    MonthlyRateGroupsOut,
    MonthlySummaryOut,
)
from app.services import orid_dhall_production_service, orid_monthly_opening_service

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get("/monthly-summary", response_model=MonthlySummaryOut)
def monthly_summary(
    _: CurrentUser,
    db: DbSession,
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
) -> MonthlySummaryOut:
    clubbed = orid_dhall_production_service.club_closed_productions_for_month(
        db,
        year=year,
        month=month,
    )
    return MonthlySummaryOut(
        year=year,
        month=month,
        orid_production=MonthlyOridProductionOut(**clubbed),
        opening=orid_monthly_opening_service.get_opening(db, year=year, month=month),
        orid_dhall_opening=orid_monthly_opening_service.stock_group_opening(
            db, year=year, month=month
        ),
        pnl=orid_monthly_opening_service.month_pnl(db, year=year, month=month),
        trade_groups=[
            {
                **group,
                "opening": orid_monthly_opening_service.stock_group_opening(
                    db, year=year, month=month, stock_group=group["stock_group"]
                ),
            }
            for group in orid_dhall_production_service.trade_groups_for_month(
                db, year=year, month=month
            )
        ],
    )


@router.put("/monthly-summary/opening", response_model=MonthlyOpeningOut)
def save_monthly_summary_opening(
    payload: MonthlyOpeningSaveIn,
    db: DbSession,
    current_user: CurrentUser,
) -> MonthlyOpeningOut:
    return orid_monthly_opening_service.save_opening(
        db,
        payload,
        updated_by=current_user.id,
    )


@router.put("/monthly-summary/byproduct-rates", response_model=MonthlyOpeningOut)
def save_monthly_summary_byproduct_rates(
    payload: MonthlyByproductRatesSaveIn,
    db: DbSession,
    current_user: CurrentUser,
) -> MonthlyOpeningOut:
    return orid_monthly_opening_service.save_byproduct_rates(
        db,
        payload,
        updated_by=current_user.id,
    )


@router.get("/monthly-summary/rate-groups", response_model=MonthlyRateGroupsOut)
def monthly_summary_rate_groups(
    _: CurrentUser,
    db: DbSession,
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    kind: Literal["sales", "purchases"] = Query(...),
    stock_group: List[str] = Query(..., min_length=1),
) -> MonthlyRateGroupsOut:
    items = orid_dhall_production_service.month_trade_rate_groups(
        db,
        kind=kind,
        year=year,
        month=month,
        stock_groups=stock_group,
    )
    return MonthlyRateGroupsOut(kind=kind, stock_groups=stock_group, items=items)
