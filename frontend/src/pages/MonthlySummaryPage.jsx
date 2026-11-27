import { useEffect, useMemo, useState } from 'react'
import { fetchMonthlySummary, saveMonthlyByproductRates } from '../api/reports'
import { FormField, FormSelect } from '../components/form/FormPanel'
import { FormattedNumberInput } from '../components/form/FormattedNumberInput'
import { useFormMessage } from '../components/form/FormMessage'
import { PrimaryContentLayout } from '../components/layout/PrimaryContentLayout'
import { RateGroupsModal } from '../components/monthly-summary/RateGroupsModal'
import {
  FY_MONTHS,
  currentFinancialYearStart,
  financialYearOptions,
} from '../utils/financialYear'
import { formatCommaNumber } from '../utils/formatNumber'
import { getApiErrorMessage } from '../utils/formValidation'

const COL_COUNT = 5
const BAG_TO_QUINTAL = 50 / 100

function calendarYearFor(fyStart, month) {
  const monthNum = Number(month)
  const start = Number(fyStart)
  return monthNum >= 4 ? start : start + 1
}

function numOrZero(value) {
  const x = value == null || value === '' ? 0 : Number(value)
  return Number.isFinite(x) ? x : 0
}

function sumOptional(...values) {
  if (
    !values.some(
      (value) => value != null && value !== '' && Number.isFinite(Number(value)),
    )
  ) {
    return null
  }
  return values.reduce((total, value) => total + numOrZero(value), 0)
}

function rateFromBagsValue(bags, value) {
  const qty = Number(bags)
  const amount = Number(value)
  if (!Number.isFinite(qty) || qty === 0 || !Number.isFinite(amount)) return null
  return Math.round((amount / (qty * BAG_TO_QUINTAL)) * 100) / 100
}

function parseRateDraft(draft) {
  const raw = String(draft ?? '').replace(/,/g, '').trim()
  if (raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

function roundWhole(value) {
  return value == null ? null : Math.round(Number(value))
}

function draftFromRate(rate) {
  return rate == null || rate === '' ? '' : String(rate)
}

function formatQty(qty) {
  if (qty == null || qty === '') return '—'
  return formatCommaNumber(qty, 2)
}

function formatPct(pct) {
  if (pct == null || pct === '') return '—'
  return `${formatCommaNumber(pct, 2)}%`
}

function formatMoney(value) {
  if (value == null || value === '') return '—'
  return formatCommaNumber(value, 2)
}

/**
 * `grossRate` is before discount; rows without a discount show the same rate twice.
 * `nettRate` overrides the Nett Rate cell; `null` leaves it blank.
 * `showValue` adds a trailing Value cell (Production tab).
 * `rateInput` replaces the Rate cell with an input.
 * `blankRateValue` leaves the Rate and Value cells empty (Production total row).
 * `highlight` tints the row background (Orid Raw input row).
 */
function MetricRow({
  label,
  qty,
  pct,
  grossRate,
  rate,
  nettRate,
  emphasis = false,
  onRateClick,
  showValue = false,
  value,
  rateInput,
  blankRateValue = false,
  highlight = false,
}) {
  const nett = nettRate === undefined ? rate : nettRate
  const rowClass =
    [emphasis && 'monthly-summary__total-row', highlight && 'monthly-summary__highlight-row']
      .filter(Boolean)
      .join(' ') || undefined
  return (
    <tr className={rowClass}>
      <td>{label}</td>
      <td className="win-form__table-num">{formatQty(qty)}</td>
      <td className="win-form__table-num">{formatPct(pct)}</td>
      <td className={`win-form__table-num${rateInput ? ' monthly-summary__input-cell' : ''}`}>
        {blankRateValue
          ? null
          : (rateInput ?? formatMoney(grossRate === undefined ? rate : grossRate))}
      </td>
      <td className="win-form__table-num">
        {nettRate === null ? null : onRateClick && nett != null && nett !== '' ? (
          <button
            type="button"
            className="monthly-summary__rate-link"
            title="Show rates"
            onClick={onRateClick}
          >
            {formatMoney(nett)}
          </button>
        ) : (
          formatMoney(nett)
        )}
      </td>
      {showValue ? (
        <td className="win-form__table-num">{blankRateValue ? null : formatMoney(value)}</td>
      ) : null}
    </tr>
  )
}

/** Summary tab line: 50kg bags, rate per quintal (whole rupees), value. */
function profitLabel(name, value) {
  return `${name} ${value != null && value < 0 ? 'Loss' : 'Profit'}`
}

/**
 * `discountCol` adds the Discount on Purchase and Indirect Expenses cells (Summary tab);
 * `discount` / `indirect` fill them.
 */
function SummaryRow({
  label,
  qty,
  rate,
  value,
  discount,
  indirect,
  discountCol = false,
  emphasis = false,
}) {
  return (
    <tr className={emphasis ? 'monthly-summary__total-row' : undefined}>
      <td>{label}</td>
      <td className="win-form__table-num">{formatQty(qty)}</td>
      <td className="win-form__table-num">{formatMoney(roundWhole(rate))}</td>
      {discountCol ? (
        <>
          <td className="win-form__table-num">{discount == null ? null : formatMoney(discount)}</td>
          <td className="win-form__table-num">{indirect == null ? null : formatMoney(indirect)}</td>
        </>
      ) : null}
      <td className="win-form__table-num">{formatMoney(value)}</td>
    </tr>
  )
}

const SUMMARY_COL_COUNT = 4

const SECTION_TABS = [
  { id: 'summary', label: 'Summary', empty: 'No Orid Dhall opening, purchases, production, or sales for this month.' },
  { id: 'moong', label: 'Moong', group: 'Moong Dhall', empty: 'No Moong Dhall stock, purchases, or sales for this month.' },
  { id: 'toor', label: 'Toor', group: 'Toor Dhall', empty: 'No Toor Dhall stock, purchases, or sales for this month.' },
  { id: 'sales', label: 'Sales', empty: 'No Orid sales for this month.' },
  { id: 'production', label: 'Production', empty: 'No closed Orid productions for this month.' },
  { id: 'purchases', label: 'Purchases', empty: 'No Orid purchases for this month.' },
]

export function MonthlySummaryPage() {
  const { showError, showSuccess } = useFormMessage()
  const yearOptions = useMemo(() => financialYearOptions(8), [])
  const [financialYear, setFinancialYear] = useState(() => currentFinancialYearStart())
  const [month, setMonth] = useState(() => new Date().getMonth() + 1)
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [rateGroups, setRateGroups] = useState(null)
  const [activeTab, setActiveTab] = useState('summary')
  // Production by-product rates (per quintal): saved per month, else the month's lot-weighted rate.
  const [byproductRates, setByproductRates] = useState({ split: '', rejection: '', husk: '' })
  const [savedByproductRates, setSavedByproductRates] = useState({ split: '', rejection: '', husk: '' })

  const calendarYear = calendarYearFor(financialYear, month)
  const orid = summary?.orid_production
  const lotCount = Number(orid?.lot_count) || 0
  const hasPurchases = [
    orid?.purchase_orid_dhall_qty,
    orid?.purchase_orid_dhall_split_qty,
  ].some((value) => value != null && Number(value) !== 0)
  const hasSales = [
    orid?.sales_orid_dhall_qty,
    orid?.sales_orid_dhall_split_qty,
    orid?.sales_orid_rejection_qty,
  ].some((value) => value != null && Number(value) !== 0)
  const tradeGroups = (summary?.trade_groups ?? []).map((group) => {
    // Traded stock: Total = opening + purchase; Profit = sales − sold bags at the Total rate.
    const inQty = sumOptional(group.opening?.qty, group.purchase?.qty)
    const inValue = sumOptional(group.opening?.value, group.purchase?.value)
    const salesQty = group.sales?.qty
    const salesValue = group.sales?.gross_value
    const soldCost =
      inValue != null && Number(inQty) > 0 && salesQty != null
        ? (inValue / Number(inQty)) * Number(salesQty)
        : null
    const profit =
      soldCost == null || salesValue == null ? null : Number(salesValue) - soldCost
    return {
      ...group,
      inQty,
      inValue,
      inRate: rateFromBagsValue(inQty, inValue),
      profit,
      profitRate: rateFromBagsValue(salesQty, profit),
      hasRows: [group.opening?.qty, group.purchase?.qty, salesQty].some(
        (value) => value != null && Number(value) !== 0,
      ),
    }
  })
  const activeTradeGroup = tradeGroups.find(
    (group) => group.stock_group === SECTION_TABS.find((tab) => tab.id === activeTab)?.group,
  )
  const tabHasRows = {
    moong: Boolean(activeTradeGroup?.hasRows),
    toor: Boolean(activeTradeGroup?.hasRows),
    summary: lotCount > 0 || hasPurchases || hasSales || summary?.orid_dhall_opening != null,
    sales: hasSales,
    production: lotCount > 0,
    purchases: hasPurchases,
  }[activeTab]
  const activeSection = SECTION_TABS.find((tab) => tab.id === activeTab)
  const showValueCol = activeTab === 'production'
  const metricColCount = COL_COUNT + (showValueCol ? 1 : 0)
  const purchaseTotalQty = sumOptional(
    orid?.purchase_orid_dhall_qty,
    orid?.purchase_orid_dhall_split_qty,
  )
  const purchaseTotalValue = sumOptional(
    orid?.purchase_orid_dhall_value,
    orid?.purchase_orid_dhall_split_value,
  )
  const purchaseTotalRate = rateFromBagsValue(purchaseTotalQty, purchaseTotalValue)
  const salesTotalQty = sumOptional(
    orid?.sales_orid_dhall_qty,
    orid?.sales_orid_dhall_split_qty,
    orid?.sales_orid_rejection_qty,
  )
  const salesTotalValue = sumOptional(
    orid?.sales_orid_dhall_value,
    orid?.sales_orid_dhall_split_value,
    orid?.sales_orid_rejection_value,
  )
  const salesTotalRate = rateFromBagsValue(salesTotalQty, salesTotalValue)
  // Orid Dhall value = (Orid Raw value + Tally P&L Direct Expenses) − by-product values.
  const rawValue = orid?.orid_raw_value == null ? null : Number(orid.orid_raw_value)
  const directExpenses = summary?.pnl?.direct_expenses ?? null
  const rawCostValue = rawValue == null ? null : rawValue + numOrZero(directExpenses)
  // Orid Raw qty is in quintals, so rate = value ÷ qty.
  const rawCostRate =
    rawCostValue != null && Number(orid?.orid_raw_qty) > 0
      ? rawCostValue / Number(orid.orid_raw_qty)
      : null
  const lotByproductRates = {
    split: orid?.orid_dhall_split_rate,
    rejection: orid?.orid_rejection_rate,
    husk: orid?.orid_husk_rate,
  }
  // Edited rate → bags × 0.5 × rate; unchanged rate keeps the exact lot value.
  const byproductValue = (key, qty, lotRate, lotValue) => {
    const draft = byproductRates[key]
    if (draft === draftFromRate(lotRate)) return lotValue
    const rate = parseRateDraft(draft)
    if (rate == null) return null
    return qty == null ? null : Number(qty) * BAG_TO_QUINTAL * rate
  }
  const splitValue = byproductValue(
    'split',
    orid?.orid_dhall_split_qty,
    orid?.orid_dhall_split_rate,
    orid?.orid_dhall_split_value,
  )
  const rejectionValue = byproductValue(
    'rejection',
    orid?.orid_rejection_qty,
    orid?.orid_rejection_rate,
    orid?.orid_rejection_value,
  )
  const huskValue = byproductValue(
    'husk',
    orid?.orid_husk_qty,
    orid?.orid_husk_rate,
    orid?.orid_husk_value,
  )
  // Blank or equal to the lot rate saves NULL, so the month keeps following lot data.
  const saveByproductRates = (next) => {
    if (['split', 'rejection', 'husk'].every((k) => next[k] === savedByproductRates[k])) return
    const override = (k) =>
      next[k] === '' || next[k] === draftFromRate(lotByproductRates[k]) ? null : parseRateDraft(next[k])
    void saveMonthlyByproductRates({
      year: calendarYear,
      month: Number(month),
      splitRate: override('split'),
      rejectionRate: override('rejection'),
      huskRate: override('husk'),
    })
      .then(() => {
        setSavedByproductRates(next)
        showSuccess('Rates saved')
      })
      .catch((err) => showError(getApiErrorMessage(err, 'Unable to save rates')))
  }
  // FormattedNumberInput normalises on blur; read the field text so the save sees it.
  const blurByproductRate = (key) => (e) => {
    const raw = String(e.target.value ?? '').replace(/,/g, '').trim()
    const value = raw === '' ? draftFromRate(lotByproductRates[key]) : String(Number(raw))
    const next = { ...byproductRates, [key]: value }
    setByproductRates(next)
    saveByproductRates(next)
  }
  const byproductRateInput = (key, label) => (
    <FormattedNumberInput
      value={byproductRates[key]}
      fractionDigits={2}
      selectOnFocus
      aria-label={`${label} rate`}
      onChange={(value) => setByproductRates((prev) => ({ ...prev, [key]: value }))}
      onBlur={blurByproductRate(key)}
    />
  )
  const dhallValue =
    rawValue == null
      ? null
      : rawCostValue - numOrZero(splitValue) - numOrZero(rejectionValue) - numOrZero(huskValue)
  const dhallRate = rateFromBagsValue(orid?.orid_dhall_qty, dhallValue)
  // Summary: Orid Dhall opening (Tally stock register, whole stock group) + purchase + production;
  // average rate = total value ÷ quintals.
  const dhallOpening = summary?.orid_dhall_opening
  const summaryInQty = sumOptional(
    dhallOpening?.qty,
    orid?.purchase_orid_dhall_qty,
    orid?.orid_dhall_qty,
  )
  const summaryInValue = sumOptional(
    dhallOpening?.value,
    orid?.purchase_orid_dhall_value,
    dhallValue,
  )
  // Total row: value and rate after Discount on Purchase (P&L Direct Incomes).
  // P&L Indirect Expenses are charged to Orid Dhall sales alone.
  const purchaseDiscount = summary?.pnl?.discount_on_purchase ?? null
  const indirectExpenses = summary?.pnl?.indirect_expenses ?? null
  const actualCostValue =
    summaryInValue == null
      ? null
      : summaryInValue - numOrZero(purchaseDiscount)
  const actualCostRate = rateFromBagsValue(summaryInQty, actualCostValue)
  // Profit / Loss on Orid Dhall sold: sales value − sold bags at the actual cost rate.
  const salesDhallQty = orid?.sales_orid_dhall_qty
  const salesDhallValue = orid?.sales_orid_dhall_gross_value
  const soldCostValue =
    actualCostValue != null && Number(summaryInQty) > 0 && salesDhallQty != null
      ? (actualCostValue / Number(summaryInQty)) * Number(salesDhallQty)
      : null
  const profitValue =
    soldCostValue == null || salesDhallValue == null
      ? null
      : Number(salesDhallValue) - soldCostValue
  // Orid Dhall Sales row: value and rate after Indirect Expenses.
  const salesNetValue =
    salesDhallValue == null ? null : Number(salesDhallValue) - numOrZero(indirectExpenses)
  const salesNetRate = rateFromBagsValue(salesDhallQty, salesNetValue)
  const oridProfit =
    profitValue == null ? null : profitValue - numOrZero(indirectExpenses)
  const oridProfitRate = rateFromBagsValue(salesDhallQty, oridProfit)
  const nettProfit = sumOptional(oridProfit, ...tradeGroups.map((group) => group.profit))

  const salesTotalGrossRate = rateFromBagsValue(
    salesTotalQty,
    sumOptional(
      orid?.sales_orid_dhall_gross_value,
      orid?.sales_orid_dhall_split_gross_value,
      orid?.sales_orid_rejection_gross_value,
    ),
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void fetchMonthlySummary({ year: calendarYear, month: Number(month) })
      .then((data) => {
        if (cancelled) return
        setSummary(data)
        const op = data?.orid_production
        const saved = data?.opening
        const rates = {
          split: draftFromRate(saved?.split_rate ?? op?.orid_dhall_split_rate),
          rejection: draftFromRate(saved?.rejection_rate ?? op?.orid_rejection_rate),
          husk: draftFromRate(saved?.husk_rate ?? op?.orid_husk_rate),
        }
        setByproductRates(rates)
        setSavedByproductRates(rates)
      })
      .catch((err) => {
        if (!cancelled) {
          setSummary(null)
          showError(getApiErrorMessage(err, 'Unable to load monthly summary'))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [calendarYear, month])

  return (
    <PrimaryContentLayout
      breadcrumb={[{ label: 'Orid Processing' }, { label: 'Monthly Summary' }]}
      title="Monthly Summary"
      hideFooter
    >
      <div className="recv-toolbar shrink-0">
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-2 lg:max-w-xl">
          <FormField label="Financial year">
            <FormSelect
              value={financialYear}
              onChange={(e) => setFinancialYear(Number(e.target.value))}
              disabled={loading}
            >
              {yearOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </FormSelect>
          </FormField>
          <FormField label="Month">
            <FormSelect
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              disabled={loading}
            >
              {FY_MONTHS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </FormSelect>
          </FormField>
        </div>
      </div>

      <section className="monthly-summary__block">
        <div className="stock-analysis__tabs" role="tablist" aria-label="Monthly summary sections">
          {SECTION_TABS.map((tab) => {
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`monthly-summary-tab-${tab.id}`}
                aria-selected={active}
                aria-controls="monthly-summary-panel"
                className={`stock-analysis__tab${active ? ' stock-analysis__tab--active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
        <div
          className="monthly-summary__table-wrap"
          role="tabpanel"
          id="monthly-summary-panel"
          aria-labelledby={`monthly-summary-tab-${activeTab}`}
        >
          {activeTab === 'summary' || activeTradeGroup ? (
            <table className="win-form__table win-form__table--bordered monthly-summary__table w-full text-sm">
              <colgroup>
                <col className="monthly-summary__col-label" />
                <col />
                <col />
                {activeTab === 'summary' ? (
                  <>
                    <col />
                    <col />
                  </>
                ) : null}
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th />
                  <th className="win-form__table-num">Qty</th>
                  <th className="win-form__table-num">Rate</th>
                  {activeTab === 'summary' ? (
                    <>
                      <th className="win-form__table-num">Discount on Purchase</th>
                      <th className="win-form__table-num">Indirect Expenses</th>
                    </>
                  ) : null}
                  <th className="win-form__table-num">Value</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={SUMMARY_COL_COUNT + (activeTab === 'summary' ? 2 : 0)} className="win-form__table-empty">
                      Loading…
                    </td>
                  </tr>
                ) : !tabHasRows ? (
                  <tr>
                    <td colSpan={SUMMARY_COL_COUNT + (activeTab === 'summary' ? 2 : 0)} className="win-form__table-empty">
                      {activeSection.empty}
                    </td>
                  </tr>
                ) : (
                  activeTradeGroup ? (
                  <>
                    <SummaryRow
                      label={`${activeTradeGroup.stock_group} Opening`}
                      qty={activeTradeGroup.opening?.qty}
                      rate={activeTradeGroup.opening?.rate}
                      value={activeTradeGroup.opening?.value}
                    />
                    <SummaryRow
                      label={`${activeTradeGroup.stock_group} Purchase`}
                      qty={activeTradeGroup.purchase?.qty}
                      rate={activeTradeGroup.purchase?.rate}
                      value={activeTradeGroup.purchase?.value}
                    />
                    <SummaryRow
                      label="Total"
                      qty={activeTradeGroup.inQty}
                      rate={activeTradeGroup.inRate}
                      value={activeTradeGroup.inValue}
                      emphasis
                    />
                    <SummaryRow
                      label={`${activeTradeGroup.stock_group} Sales`}
                      qty={activeTradeGroup.sales?.qty}
                      rate={activeTradeGroup.sales?.gross_rate}
                      value={activeTradeGroup.sales?.gross_value}
                    />
                    <SummaryRow
                      label={activeTradeGroup.profit != null && activeTradeGroup.profit < 0 ? 'Loss' : 'Profit'}
                      qty={activeTradeGroup.sales?.qty}
                      rate={activeTradeGroup.profitRate}
                      value={activeTradeGroup.profit}
                      emphasis
                    />
                  </>
                ) : (
                  <>
                    <SummaryRow
                      discountCol
                      label="Orid Dhall Opening"
                      qty={dhallOpening?.qty}
                      rate={dhallOpening?.rate}
                      value={dhallOpening?.value}
                    />
                    <SummaryRow
                      discountCol
                      label="Orid Dhall Purchase"
                      qty={orid.purchase_orid_dhall_qty}
                      rate={orid.purchase_orid_dhall_rate}
                      value={orid.purchase_orid_dhall_value}
                    />
                    <SummaryRow
                      discountCol
                      label="Orid Dhall Production"
                      qty={orid.orid_dhall_qty}
                      rate={dhallRate}
                      value={dhallValue}
                    />
                    <SummaryRow
                      discountCol
                      label="Total"
                      qty={summaryInQty}
                      rate={actualCostRate}
                      value={actualCostValue}
                      discount={purchaseDiscount == null ? null : -purchaseDiscount}
                      emphasis
                    />
                    <SummaryRow
                      discountCol
                      label="Orid Dhall Sales"
                      qty={orid.sales_orid_dhall_qty}
                      rate={salesNetRate}
                      value={salesNetValue}
                      indirect={indirectExpenses == null ? null : -indirectExpenses}
                    />
                    <SummaryRow
                      discountCol
                      label={profitLabel('Orid Dhall', oridProfit)}
                      qty={salesDhallQty}
                      rate={oridProfitRate}
                      value={oridProfit}
                      emphasis
                    />
                    {tradeGroups
                      .filter((group) => group.hasRows)
                      .map((group) => (
                        <SummaryRow
                          discountCol
                          key={group.stock_group}
                          label={profitLabel(group.stock_group, group.profit)}
                          qty={group.sales?.qty}
                          rate={group.profitRate}
                          value={group.profit}
                        />
                      ))}
                    <SummaryRow
                      discountCol
                      label={nettProfit != null && nettProfit < 0 ? 'Nett Loss' : 'Nett Profit'}
                      value={nettProfit}
                      emphasis
                    />
                  </>
                )
                )}
              </tbody>
            </table>
          ) : (
            <table className="win-form__table win-form__table--bordered monthly-summary__table w-full text-sm">
              <colgroup>
                <col className="monthly-summary__col-label" />
                <col />
                <col className="monthly-summary__col-pct" />
                <col />
                <col />
                {showValueCol ? <col /> : null}
              </colgroup>
              <thead>
                <tr>
                  <th />
                  <th className="win-form__table-num">Qty</th>
                  <th className="win-form__table-num">
                    %
                  </th>
                  <th className="win-form__table-num">Rate</th>
                  <th className="win-form__table-num">Nett Rate</th>
                  {showValueCol ? <th className="win-form__table-num">Value</th> : null}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={metricColCount} className="win-form__table-empty">
                      Loading…
                    </td>
                  </tr>
                ) : !tabHasRows ? (
                  <tr>
                    <td colSpan={metricColCount} className="win-form__table-empty">
                      {activeSection.empty}
                    </td>
                  </tr>
                ) : (
                  <>
                    {activeTab === 'sales' ? (
                      <>
                        <MetricRow
                          label="Orid Dhall"
                          qty={orid.sales_orid_dhall_qty}
                          grossRate={orid.sales_orid_dhall_gross_rate}
                          onRateClick={() =>
                            setRateGroups({ kind: 'sales', title: 'Sales · Orid Dhall', stockGroups: ['Orid Dhall'] })
                          }
                          rate={orid.sales_orid_dhall_rate}
                        />
                        <MetricRow
                          label="Orid Dhall Split"
                          qty={orid.sales_orid_dhall_split_qty}
                          grossRate={orid.sales_orid_dhall_split_gross_rate}
                          onRateClick={() =>
                            setRateGroups({ kind: 'sales', title: 'Sales · Orid Dhall Split', stockGroups: ['Orid Dhall Split'] })
                          }
                          rate={orid.sales_orid_dhall_split_rate}
                        />
                        <MetricRow
                          label="Orid Dhall Rejection"
                          qty={orid.sales_orid_rejection_qty}
                          grossRate={orid.sales_orid_rejection_gross_rate}
                          onRateClick={() =>
                            setRateGroups({ kind: 'sales', title: 'Sales · Orid Dhall Rejection', stockGroups: ['Orid Dhall Rejection'] })
                          }
                          rate={orid.sales_orid_rejection_rate}
                        />
                        <MetricRow
                          label="Sales Total"
                          qty={salesTotalQty}
                          grossRate={salesTotalGrossRate}
                          onRateClick={() =>
                            setRateGroups({ kind: 'sales', title: 'Sales Total', stockGroups: ['Orid Dhall', 'Orid Dhall Split', 'Orid Dhall Rejection'] })
                          }
                          rate={salesTotalRate}
                          emphasis
                        />
                      </>
                    ) : null}
                    {activeTab === 'production' ? (
                      <>
                        <MetricRow
                          label="Orid Raw"
                          highlight
                          qty={orid.orid_raw_qty}
                          pct={orid.orid_raw_pct}
                          rate={roundWhole(orid.orid_raw_rate)}
                          showValue
                          value={rawValue}
                          nettRate={null}
                        />
                        <MetricRow
                          label="Direct Expenses"
                          nettRate={null}
                          showValue
                          value={directExpenses}
                        />
                        <MetricRow
                          label="Orid Raw + Direct Expenses"
                          highlight
                          qty={orid.orid_raw_qty}
                          rate={roundWhole(rawCostRate)}
                          nettRate={null}
                          showValue
                          value={rawCostValue}
                        />
                        <MetricRow
                          label="Orid Dhall"
                          qty={orid.orid_dhall_qty}
                          pct={orid.orid_dhall_pct}
                          rate={roundWhole(dhallRate)}
                          nettRate={roundWhole(dhallRate)}
                          showValue
                          value={dhallValue}
                        />
                        <MetricRow
                          label="Orid Dhall Split"
                          qty={orid.orid_dhall_split_qty}
                          pct={orid.orid_dhall_split_pct}
                          rateInput={byproductRateInput('split', 'Orid Dhall Split')}
                          showValue
                          value={splitValue}
                          nettRate={null}
                        />
                        <MetricRow
                          label="Orid Dhall Rejection"
                          qty={orid.orid_rejection_qty}
                          pct={orid.orid_rejection_pct}
                          rateInput={byproductRateInput('rejection', 'Orid Dhall Rejection')}
                          showValue
                          value={rejectionValue}
                          nettRate={null}
                        />
                        <MetricRow
                          label="Orid Husk"
                          qty={orid.orid_husk_qty}
                          pct={orid.orid_husk_pct}
                          rateInput={byproductRateInput('husk', 'Orid Husk')}
                          showValue
                          value={huskValue}
                          nettRate={null}
                        />
                        <MetricRow
                          label="Net Dhall Yield"
                          qty={orid.overall_qty}
                          pct={orid.overall_pct}
                          showValue
                          blankRateValue
                          nettRate={null}
                          emphasis
                        />
                      </>
                    ) : null}
                    {activeTab === 'purchases' ? (
                      <>
                        <MetricRow
                          label="Orid Dhall Purchase"
                          qty={orid.purchase_orid_dhall_qty}
                          onRateClick={() =>
                            setRateGroups({ kind: 'purchases', title: 'Purchases · Orid Dhall', stockGroups: ['Orid Dhall'] })
                          }
                          rate={orid.purchase_orid_dhall_rate}
                        />
                        <MetricRow
                          label="Orid Dhall Split Purchase"
                          qty={orid.purchase_orid_dhall_split_qty}
                          onRateClick={() =>
                            setRateGroups({ kind: 'purchases', title: 'Purchases · Orid Dhall Split', stockGroups: ['Orid Dhall Split'] })
                          }
                          rate={orid.purchase_orid_dhall_split_rate}
                        />
                        <MetricRow
                          label="Purchase Total"
                          qty={purchaseTotalQty}
                          onRateClick={() =>
                            setRateGroups({ kind: 'purchases', title: 'Purchase Total', stockGroups: ['Orid Dhall', 'Orid Dhall Split'] })
                          }
                          rate={purchaseTotalRate}
                          emphasis
                        />
                      </>
                    ) : null}
                  </>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
      {rateGroups ? (
        <RateGroupsModal
          title={rateGroups.title}
          kind={rateGroups.kind}
          stockGroups={rateGroups.stockGroups}
          year={calendarYear}
          month={Number(month)}
          onClose={() => setRateGroups(null)}
        />
      ) : null}
    </PrimaryContentLayout>
  )
}
