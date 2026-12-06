// 🌐 The website's Terms of Service, Privacy Policy and Refund & Guarantee Policy (owner, 6 Dec 2026): DRAFTS for the
// owner to read before release. Website only (_web_page_html puts this file in <head>; the Mini App never loads it).
// Plain text only: each section is [heading, paragraph, paragraph …]; web_theme.js draws them with textContent.
// Open points for the owner (not shown on the page; listed in MAP.md B10 Web audit C):
//  - the name of the business or person who operates Medic Accounts, and where it is based.
//  - the "not affiliated with or endorsed by" wording under Terms → Product names: please confirm.
//  - how long receipts and order records are kept, if you want to state it.
//  - the name of whoever is responsible for this data (the operator of Medic Accounts) and a contact address, if you want one besides WhatsApp and Telegram.
//  - what happens when a customer has paid but wants to cancel before delivery.
//  - when a refund is given (for example, if we cannot deliver), how much, how it is paid back, and within how many days a customer must ask.
//  - what happens if a subscription was set up with wrong details the customer gave.
const WEB_LEGAL = {
  updated: '6 December 2026',
  terms: {title: 'Terms of Service', sections: [
    ['About us', 'Medic Accounts (medicaccounts.app) sells subscriptions to medical study and reference resources such as iMD, UpToDate, AMBOSS, MKSAP and BoardVitals, and other subscriptions listed in the shop. The same shop is also available in Telegram (@MedicAccounts_bot).'],
    ['Your account', 'You need an account with a confirmed email address to order on the website. Keep your password to yourself: you are responsible for what is done with your account. You can log out on every device from My account.'],
    ['Orders', 'When you place an order you choose a payment method, pay, and upload your payment receipt. Our team checks every receipt by hand; your order is confirmed only once the payment has been checked.',
      'Some subscriptions need account details from you (for example a username and email for a new account, or your existing login for a renewal). Please make sure they are correct: an account set up with the details you gave cannot always be changed afterwards.'],
    ['Delivery', 'Once your payment is confirmed, iMD is usually delivered within minutes and other subscriptions within 24–48 hours. We email you when your order is ready, and the login is under My subscriptions on the website.'],
    ['Using your subscription', 'Follow the notes that come with your subscription (for example, an UpToDate account is for the UpToDate mobile app unless your plan includes the website). Do not share the login with others or change its details unless the notes say you may: this can get the account blocked by the provider.',
      'UpToDate accounts are disabled by UpToDate after 3 months; we renew them for you automatically, you don\'t have to do anything.'],
    ['Guarantee', 'Every subscription is guaranteed for its full duration. If you lose access, contact us and we will renew or fix it. See the Refund & Guarantee Policy.'],
    ['Product names', 'Product names and logos belong to their owners. Medic Accounts is not affiliated with or endorsed by them.'],
    ['Changes', 'We may update these terms. The date at the top shows the latest version.'],
    ['Contact', 'Questions? Message us on WhatsApp or Telegram (links below).']]},
  privacy: {title: 'Privacy Policy', sections: [
    ['What we keep', 'Your email address and, if you give them, your name and WhatsApp number; your password, stored only as a one-way hash (never readable); your orders and their status; the account details you send us for an order; the logins we deliver to you; the messages you send us in the website chat or a ticket, and our replies.',
      'Payment receipts you upload are sent to our team to check your payment. The website keeps a fingerprint of each receipt file to notice a receipt that was already used, and the name of the person who paid.',
      'If you sign in with Google we receive only your Google account\'s id and email address. If you sign in with Telegram we receive your Telegram id and username.'],
    ['Why', 'To run your account, take and deliver your orders, check payments, answer you, and keep the shop safe (for example, limits on log-in attempts). We don\'t sell your data and we don\'t use it for advertising.'],
    ['Emails', 'We email you about your account (confirming your email, resetting your password) and your orders (ready, updated). Order emails never contain your login: you read it on the website after logging in. Our emails are sent by our email provider.'],
    ['Your browser', 'The website keeps your log-in session and your cart in your browser so they are still there next time. The details you type at checkout are kept only in this browser tab until the order is placed, and never the passwords you type for an account.'],
    ['How long', 'As long as you have an account and as the law requires for sales records. Log-in sessions end after 30 days without use.'],
    ['Your choices', 'You can change your password, disconnect Google and log out on every device under My account. To see, correct or delete your data, message us on WhatsApp or Telegram.'],
    ['Contact']]},
  refunds: {title: 'Refund & Guarantee Policy', sections: [
    ['Our guarantee', 'Every subscription is guaranteed for its full duration. If you lose access to an account we delivered, contact us on WhatsApp or Telegram, or open a ticket on the subscription under My subscriptions, and we will renew it or fix it.',
      'UpToDate accounts are disabled by UpToDate after 3 months and we renew them automatically for you.'],
    ['Before delivery', 'An order that hasn\'t been paid yet can be cancelled under My subscriptions → Pending subscriptions.'],
    ['Refunds', 'For refunds, please contact us on WhatsApp or Telegram.']]}
};
