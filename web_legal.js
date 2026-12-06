// 🌐 The website's Terms of Service and Refund & Guarantee Policy (owner reviewed the drafts, 7 Dec 2026). Website only
// (_web_page_html puts this file in <head>; the Mini App never loads it). No Privacy Policy (owner: "Forget privacy
// policy"): #privacy keeps web_login.js's own privacy note.
// Switch: published true shows the footer's Legal column and #terms / #refunds; false hides them again.
// Plain text only: each section is [heading, paragraph, paragraph …]; web_theme.js draws them with textContent.
// Point 4 of the review (the name of the business or person who operates Medic Accounts) was deliberately skipped by the owner.
const WEB_LEGAL = {
  published: true,
  updated: '7 December 2026',
  terms: {title: 'Terms of Service', sections: [
    ['About us', 'Medic Accounts (medicaccounts.app) sells subscriptions to medical study and reference resources such as iMD, UpToDate, AMBOSS, MKSAP and BoardVitals, and other subscriptions listed in the shop. The same shop is also available in Telegram (@MedicAccounts_bot).'],
    ['Your account', 'You need an account with a confirmed email address to order on the website. Keep your password to yourself: you are responsible for what is done with your account. You can log out on every device from My account.'],
    ['Orders', 'When you place an order you choose a payment method, pay, and upload your payment receipt. Payments are checked by our team with the help of an automated check (an AI service reads the receipt). Your order is confirmed once the payment has been checked.',
      'Some subscriptions need account details from you (for example a username and email for a new account, or your existing login for a renewal). Please make sure you enter them correctly: we don\'t hold responsibility for not being able to change them after the account is delivered.'],
    ['Delivery', 'Once your payment is confirmed, your subscription is delivered within 48 hours. We email you when your order is ready, and the login is under My subscriptions on the website.'],
    ['Using your subscription', 'Follow the notes that come with your subscription (for example, an UpToDate account is for the UpToDate mobile app unless your plan includes the website). Do not share the login with others or change its details unless the notes say you may: this can get the account blocked by the provider.'],
    ['Guarantee', 'Every subscription is guaranteed for its full duration: if you lose access, contact us and we will renew or fix it. See the Refund & Guarantee Policy.'],
    ['Product names', 'Product names and logos belong to their owners. Medic Accounts is not affiliated with or endorsed by them, except for iMD: we are official resellers of iMD (licensed for Telegram ID @imd_arabia).'],
    ['Changes', 'We may update these terms. The date at the top shows the latest version.'],
    ['Contact', 'Questions? Message us on WhatsApp or Telegram (links below).']]},
  refunds: {title: 'Refund & Guarantee Policy', sections: [
    ['Our guarantee', 'If you face any problem with your account, we are determined to fix it and give you access again. Open a ticket on the subscription under My subscriptions, or contact us on WhatsApp or Telegram.'],
    ['If we can\'t restore access', 'If, for any reason, we couldn\'t get your access back within 10 days of the problem, you can ask for a refund by contacting us on Telegram or WhatsApp.',
      'The refund is calculated based on the remaining days of your subscription. For example, if you are eligible for a refund and you have already used 6 months of a one-year account, you get half your money back.'],
    ['Orders not delivered', 'If you paid and your order wasn\'t delivered within 72 hours, you are eligible for a refund: contact us to ask for it.',
      'An order that hasn\'t been paid yet can be cancelled under My subscriptions → Pending subscriptions.'],
    ['Account details you give us', 'When you submit your details for an account registration, make sure you enter them correctly. We don\'t hold responsibility for not being able to change them after the account is delivered.'],
    ['How to ask', 'To ask for a refund, contact us on WhatsApp or Telegram (links below).']]}
};
