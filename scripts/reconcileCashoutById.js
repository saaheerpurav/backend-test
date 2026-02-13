require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { reconcileCashoutById } = require('../workers/walletReconciliationWorker');

async function main() {
  const cashoutId = process.argv[2];
  if (!cashoutId) {
    console.error('Usage: node scripts/reconcileCashoutById.js <cashout_id>');
    process.exit(1);
  }

  try {
    const result = await reconcileCashoutById(cashoutId);
    console.log(JSON.stringify({ success: true, result }, null, 2));
    process.exit(0);
  } catch (error) {
    console.error(JSON.stringify({ success: false, error: error.message }, null, 2));
    process.exit(1);
  }
}

main();
