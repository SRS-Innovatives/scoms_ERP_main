/**
 * Payment pages (PhonePe / Paytm) hand over to the parent's UPI app with intent:// or upi:// links —
 * appLinkOf turns Android's intent:// form into a link Linking.openURL can open.
 */
import { appLinkOf } from '../src/modules/fees/components/PaymentWebPanel';

jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));

describe('appLinkOf', () => {
  it('turns an intent:// UPI link into upi://', () => {
    expect(appLinkOf('intent://pay?pa=school@upi&am=100.00&cu=INR#Intent;scheme=upi;package=com.phonepe.app;end'))
      .toBe('upi://pay?pa=school@upi&am=100.00&cu=INR');
  });
  it('keeps upi:// and app links as they are', () => {
    expect(appLinkOf('upi://pay?pa=a@b')).toBe('upi://pay?pa=a@b');
    expect(appLinkOf('phonepe://pay?x=1')).toBe('phonepe://pay?x=1');
  });
  it('leaves an intent link without a scheme unchanged', () => {
    expect(appLinkOf('intent://x#Intent;package=a;end')).toBe('intent://x#Intent;package=a;end');
  });
});
