import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ConsentPurpose } from './types.ts';

export const brand = JSON.parse(readFileSync(fileURLToPath(new URL('../../../brand.json', import.meta.url)), 'utf8'));
export const NOTICE_VERSION: string = brand.privacyNoticeVersion;
export const MIN_AGE: number = brand.minimumAge;

export type Lang = 'en' | 'hi';
export const PURPOSES: { id: ConsentPurpose; required: boolean; title: string; detail: string }[] = [
  { id: 'service', required: true, title: 'Run my Cura account', detail: 'Use my name, email, files, sessions and payments to provide cloud apps, Cloud Drive, renders and billing. Without this Cura cannot work, so withdrawing it closes the account.' },
  { id: 'product_emails', required: false, title: 'Product emails', detail: 'Send me occasional emails about new apps and features.' },
  { id: 'usage_analytics', required: false, title: 'Usage analytics', detail: 'Use anonymous app usage data (which screens are opened, errors) to improve Cura. No file contents.' }
];

const PURPOSES_HI: Record<ConsentPurpose, { title: string; detail: string }> = {
  service: { title: 'मेरा Cura खाता चलाना', detail: 'क्लाउड ऐप, Cloud Drive, रेंडर और बिलिंग देने के लिए मेरे नाम, ईमेल, फ़ाइलों, सत्रों और भुगतानों का उपयोग करें। इसके बिना Cura काम नहीं कर सकता, इसलिए इसे वापस लेने पर खाता बंद हो जाता है।' },
  product_emails: { title: 'उत्पाद ईमेल', detail: 'नए ऐप और सुविधाओं के बारे में कभी-कभार ईमेल भेजें।' },
  usage_analytics: { title: 'उपयोग विश्लेषण', detail: 'Cura को बेहतर बनाने के लिए गुमनाम उपयोग डेटा (कौन सी स्क्रीन खुली, त्रुटियाँ) का उपयोग करें। फ़ाइलों की सामग्री नहीं।' }
};
export const purposes = (lang: Lang) => PURPOSES.map((p) => (lang === 'hi' ? { ...p, ...PURPOSES_HI[p.id] } : p));

/**
 * Privacy notice under the Digital Personal Data Protection Act, 2023 (s.5).
 * Plain language, itemised. Placeholders in brand.json must be filled and the
 * text reviewed by a lawyer before launch.
 */
export function notice(lang: Lang = 'en') {
  if (lang === 'hi') return noticeHi();
  return {
    lang: 'en',
    version: NOTICE_VERSION,
    fiduciary: { name: brand.legalEntity, address: brand.address, contact: brand.supportEmail },
    dataWeCollect: [
      'Name and email address',
      'A yes/no declaration that you are 18 or older (we do not store your date of birth)',
      'Files you put in Cloud Drive and the projects you create',
      'Session and render history: which app, when, how long, cost',
      'Wallet balance and payment records (card and UPI details stay with the payment provider)',
      'Your consent choices and when you made them'
    ],
    purposes: PURPOSES,
    retention: [
      'Account data and files: kept while your account is open, deleted within 30 days of account deletion. Accounts unused for 3 years are deleted after a 48-hour warning.',
      'Payment records: kept for 8 years where Indian tax law requires, with your name and email removed.',
      'Consent records: kept to prove consent, with your name and email removed after deletion.'
    ],
    processors: [
      'Amazon Web Services, Mumbai region (ap-south-1): servers, database and Cloud Drive storage',
      'IBEE: cloud GPU machines in India that run your Blender and Resolve sessions',
      'Razorpay: payments (UPI, cards, net banking)',
      'Amazon SES, Mumbai region: account and receipt emails'
    ],
    whereStored: 'All personal data is stored and processed in India. It is not transferred outside India.',
    security: 'Data is encrypted in transit (HTTPS) and at rest. Each person can only reach their own data, and access is logged.',
    withdraw: 'Withdraw optional consents any time in Settings › Privacy & data. It is as easy as giving them, and processing for that purpose stops.',
    yourRights: [
      'See a summary of your data and download a copy (Settings › Privacy & data)',
      'Correct or update your name and email',
      'Withdraw any consent, as easily as you gave it',
      'Delete your account and data',
      'Nominate someone to exercise these rights if you die or cannot act',
      'Raise a grievance with our Grievance Officer, and if unresolved, complain to the Data Protection Board of India'
    ],
    grievanceOfficer: brand.grievanceOfficer,
    children: `Cura is only for people aged ${MIN_AGE} or older. We do not knowingly process data of children.`,
    board: 'If we do not resolve your complaint, you can complain to the Data Protection Board of India.',
    languages: 'Available in English and Hindi. Ask the Grievance Officer for a copy in any other language in the Eighth Schedule of the Constitution.'
  };
}

// Hindi translation: to be checked by a native speaker and the lawyer before launch.
function noticeHi() {
  return {
    lang: 'hi',
    version: NOTICE_VERSION,
    fiduciary: { name: brand.legalEntity, address: brand.address, contact: brand.supportEmail },
    dataWeCollect: [
      'नाम और ईमेल पता',
      `एक हाँ/ना घोषणा कि आपकी आयु ${MIN_AGE} वर्ष या उससे अधिक है (हम आपकी जन्मतिथि संग्रहीत नहीं करते)`,
      'Cloud Drive में रखी आपकी फ़ाइलें और आपके बनाए प्रोजेक्ट',
      'सत्र और रेंडर का इतिहास: कौन सा ऐप, कब, कितनी देर, कितना खर्च',
      'वॉलेट बैलेंस और भुगतान रिकॉर्ड (कार्ड और UPI विवरण भुगतान प्रदाता के पास रहते हैं)',
      'आपकी सहमति के विकल्प और उन्हें कब चुना गया'
    ],
    purposes: purposes('hi'),
    retention: [
      'खाता डेटा और फ़ाइलें: खाता खुला रहने तक रखी जाती हैं, खाता हटाने के 30 दिनों के भीतर हटा दी जाती हैं। 3 साल तक उपयोग न होने वाले खाते 48 घंटे की चेतावनी के बाद हटा दिए जाते हैं।',
      'भुगतान रिकॉर्ड: भारतीय कर कानून के अनुसार 8 वर्ष तक, आपका नाम और ईमेल हटाकर।',
      'सहमति रिकॉर्ड: सहमति साबित करने के लिए, हटाने के बाद आपका नाम और ईमेल हटाकर।'
    ],
    processors: [
      'Amazon Web Services, मुंबई क्षेत्र (ap-south-1): सर्वर, डेटाबेस और Cloud Drive संग्रहण',
      'IBEE: भारत में क्लाउड GPU मशीनें जो आपके Blender और Resolve सत्र चलाती हैं',
      'Razorpay: भुगतान (UPI, कार्ड, नेट बैंकिंग)',
      'Amazon SES, मुंबई क्षेत्र: खाते और रसीद के ईमेल'
    ],
    whereStored: 'सारा व्यक्तिगत डेटा भारत में संग्रहीत और संसाधित होता है। इसे भारत से बाहर नहीं भेजा जाता।',
    security: 'डेटा भेजते समय (HTTPS) और संग्रहीत रहते हुए एन्क्रिप्ट किया जाता है। हर व्यक्ति केवल अपना डेटा देख सकता है, और हर पहुँच दर्ज की जाती है।',
    withdraw: 'वैकल्पिक सहमतियाँ कभी भी सेटिंग्स › गोपनीयता और डेटा में वापस लें। यह देने जितना ही आसान है, और उस उद्देश्य के लिए प्रसंस्करण बंद हो जाता है।',
    yourRights: [
      'अपने डेटा का सारांश देखें और उसकी प्रति डाउनलोड करें',
      'अपना नाम और ईमेल सुधारें या अपडेट करें',
      'कोई भी सहमति वापस लें, उतनी ही आसानी से जितनी आसानी से दी थी',
      'अपना खाता और डेटा हटाएँ',
      'किसी व्यक्ति को नामित करें जो आपकी मृत्यु या असमर्थता की स्थिति में ये अधिकार उपयोग कर सके',
      'हमारे शिकायत अधिकारी के पास शिकायत करें, और समाधान न होने पर भारतीय डेटा संरक्षण बोर्ड से शिकायत करें'
    ],
    grievanceOfficer: brand.grievanceOfficer,
    children: `Cura केवल ${MIN_AGE} वर्ष या उससे अधिक आयु के लोगों के लिए है। हम जानबूझकर बच्चों का डेटा संसाधित नहीं करते।`,
    board: 'यदि हम आपकी शिकायत का समाधान नहीं करते, तो आप भारतीय डेटा संरक्षण बोर्ड से शिकायत कर सकते हैं।',
    languages: 'अंग्रेज़ी और हिंदी में उपलब्ध। संविधान की आठवीं अनुसूची की किसी अन्य भाषा में प्रति के लिए शिकायत अधिकारी से पूछें।'
  };
}

/** Age from a YYYY-MM-DD date, on the given day. Used once at sign-up, never stored. */
export function ageOn(dob: string, today = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const birth = new Date(Date.UTC(y, mo - 1, d));
  if (birth.getUTCMonth() !== mo - 1 || birth > today) return null;
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < mo || (today.getUTCMonth() + 1 === mo && today.getUTCDate() < d)) age--;
  return age;
}

const SALT = process.env.ERASURE_SALT || 'cura-local-dev-salt';
export const pseudonym = (userId: string) => 'erased-' + createHmac('sha256', SALT).update(userId).digest('hex').slice(0, 16);
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
