/**
 * The "no real messages" switch. With SCOMS_NO_OUTBOUND=1 every outside send is simulated (logged as usual, never
 * dispatched): SMS (whatever gateway — the server's key or one a Super Admin saved in the database), email, WhatsApp,
 * phone push notifications and AI answers.
 *
 * The test command turns it on (scripts/run-tests.mjs): the test suite reads the real .env, and without this it called
 * Fast2SMS for real, to made-up phone numbers — once the account has credit that would text strangers and spend money.
 * Never set it on a live server.
 */
const outboundDisabled = () => process.env.SCOMS_NO_OUTBOUND === '1';

module.exports = { outboundDisabled };
