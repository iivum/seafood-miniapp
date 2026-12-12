function roundYuan(amount) {
  return Math.round(amount * 100) / 100
}
function formatYuan(amount) {
  return roundYuan(amount).toFixed(2)
}
export { roundYuan, formatYuan }
