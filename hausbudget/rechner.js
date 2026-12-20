// Nominal rates in percent, equal end-of-month payments, full payout at t = 0.
// No rounding within the schedule. The last payment can be smaller.
export function readNumber(raw, percent = false) {
  const s = raw.trim().replace(/\s/g, '').replace(percent ? /%$/ : /€$/, '');
  if (!percent && /^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) {
    return Number(s.replaceAll('.', '').replace(',', '.'));
  }
  if (!/^-?\d+([.,]\d{1,2})?$/.test(s)) return NaN;
  return Number(s.replace(',', '.'));
}

function amortize(principal, annual, repayment, years) {
  const i = annual / 1200;
  const monthly = principal * ((annual + repayment) / 1200);
  const rows = [];
  let debt = principal;
  for (let year = 1; year <= years && debt > 0; year++) {
    const start = debt;
    let interest = 0;
    for (let m = 0; m < 12 && debt > 0; m++) {
      const due = debt * i;
      interest += due;
      debt = Math.max(0, debt - (monthly - due));
      if (debt < 1e-6) debt = 0;
    }
    rows.push({year, interest, repaid: start - debt, debt});
  }
  // Implied number of payments if the initial conditions never change.
  const term = principal === 0 ? 0 : Math.ceil((i === 0
    ? 1200 / repayment : Math.log1p(annual / repayment) / Math.log1p(i)) - 1e-8);
  return {monthly, rows, debt, term};
}

function installment(debt, newInterest, months) {
  if (debt <= 0) return 0;
  const r = newInterest / 1200;
  if (months <= 0) return debt;
  return r === 0 ? debt / months : debt * r / -Math.expm1(-months * Math.log1p(r));
}

export function calculate(v) {
  const available = v.detailed
    ? v.net1 + v.net2 - v.expenses - v.running
    : v.rent + v.savings - v.extra;
  const total = v.build + v.land;
  const credit = Math.max(0, total - v.cash);
  const base = amortize(credit, v.apr, v.repay, v.years);
  const free = available - base.monthly;
  const gap = free - v.buffer;
  const budgets = [1.5, 1, 0].map(multiplier => {
    const reserve = v.buffer * multiplier;
    const rate = available - reserve;
    const limit = rate < -1e-7 ? null : Math.floor(v.cash + Math.max(0, rate) * 1200 / (v.apr + v.repay) + 1e-7);
    return {reserve, rate, limit};
  });
  const raisedCost = v.build + v.build * v.overrun / 100 + v.land;
  const raised = amortize(Math.max(0, raisedCost - v.cash), v.apr, v.repay, v.years);
  function refinance(loan) {
    return installment(loan.debt, v.nextApr, loan.term - v.years * 12);
  }
  const scenarios = [
    {rate: base.monthly, loss: v.loss},
    {rate: raised.monthly, loss: 0},
    {rate: refinance(base), loss: 0},
    {rate: refinance(raised), loss: v.loss}
  ].map(item => ({...item, free: available - item.rate - item.loss}));
  return {available, total, credit, base, free, gap, budgets, scenarios};
}
