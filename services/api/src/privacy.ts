import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ConsentPurpose } from './types.ts';
import { POLICY_VERSION } from './policies.ts';

export const brand = JSON.parse(readFileSync(fileURLToPath(new URL('../../../brand.json', import.meta.url)), 'utf8'));
export const NOTICE_VERSION = POLICY_VERSION;
export const MIN_AGE: number = brand.minimumAge;

export type Lang = 'en' | 'hi';
export const PURPOSES: { id: ConsentPurpose; required: boolean; title: string; detail: string }[] = [
  { id: 'service', required: true, title: 'Run my Reanderly account', detail: 'Use my sign-in and account information, files, sessions and payment references to provide the requested demo workspace. This is needed to operate the account. To withdraw it, use the account deletion flow.' },
  { id: 'product_emails', required: false, title: 'Product emails', detail: 'Allow occasional emails about new apps and features, if a reviewed email service is configured.' },
  { id: 'usage_analytics', required: false, title: 'Usage analytics', detail: 'Allow optional screen usage and error data to improve Reanderly, if a reviewed analytics service is enabled. File contents are not intended for analytics.' }
];

const PURPOSES_HI: Record<ConsentPurpose, { title: string; detail: string }> = {
  service: { title: 'मेरा Reanderly खाता चलाना', detail: 'डेमो सेवा चलाने के लिए साइन-इन, खाते की जानकारी, फ़ाइलें, सत्र और भुगतान संदर्भ का उपयोग करें। इसे वापस लेने के लिए खाता हटाने की व्यवस्था का उपयोग करें।' },
  product_emails: { title: 'उत्पाद ईमेल', detail: 'यदि समीक्षा की गई ईमेल सेवा कॉन्फ़िगर हो, नए ऐप और सुविधाओं के बारे में कभी-कभार ईमेल भेजने की अनुमति दें।' },
  usage_analytics: { title: 'उपयोग विश्लेषण', detail: 'यदि समीक्षा की गई विश्लेषण सेवा चालू हो तो Reanderly बेहतर बनाने के लिए स्क्रीन उपयोग और त्रुटि डेटा की अनुमति दें। फ़ाइलों की सामग्री विश्लेषण के लिए नहीं है।' }
};
export const purposes = (lang: Lang) => PURPOSES.map((p) => (lang === 'hi' ? { ...p, ...PURPOSES_HI[p.id] } : p));

/**
 * Development draft privacy notice, prepared for review alongside applicable
 * requirements including India's DPDP Act. Operator placeholders, translations,
 * data inventory and text must be validated before launch.
 */
export function notice(lang: Lang = 'en') {
  if (lang === 'hi') return noticeHi();
  return {
    lang: 'en',
    version: NOTICE_VERSION,
    status: 'draft' as const,
    disclaimer: 'Controlled development demo only. Operator details, processors, retention, security and rights handling need verification and legal review before publication. Do not submit sensitive or important data.',
    fiduciary: { name: brand.legalEntity, address: brand.address, contact: brand.supportEmail },
    dataWeCollect: [
      'Name, email address and sign-in information (if configured, Google account identifier and basic profile)',
      'A yes/no declaration that you are 18 or older (we do not store your date of birth)',
      'Files you put in Cloud Drive and the projects you create',
      'Session and render history: which app, when, how long, cost',
      'Wallet balance and payment references. Payments may be simulated or in a gateway sandbox; no raw card or UPI credentials should be submitted to Reanderly.',
      'Your consent choices, policy acknowledgements, settings, requests for assistance and their dates'
    ],
    purposes: PURPOSES,
    retention: [
      'Prototype account and file data are retained in configured storage. A development deletion and inactivity workflow exists, but complete vendor/backup deletion and deletion deadlines require verification.',
      'The deletion workflow retains some pseudonymized payment and consent records. No approved retention periods are claimed; finalize each category and legal retention obligations before launch.'
    ],
    processors: [
      'The development app can store records locally and use local file storage and an email outbox; some GPU and payment operations may be simulated.',
      'If configured, sign-in, cloud compute, object storage, payments and email may involve external providers. Confirm the actually deployed processors and regions before publication.'
    ],
    whereStored: 'The deployment location and any international data transfers depend on actual provider configuration and have not been finalized.',
    security: 'Prototype access checks and local storage are not proof of production-grade security. HTTPS, encryption, access logging and tenant isolation require verification before public use.',
    withdraw: 'Change optional consent choices in Settings › Privacy & data. The handling of any enabled optional processing must be verified.',
    yourRights: [
      'Use the prototype data summary and export in Settings › Privacy & data (verify all deployed data is included before launch)',
      'Correct or update your name and email',
      'Change optional consent in Settings; withdraw service consent through account deletion',
      'Request account deletion through the prototype flow',
      'Nominate someone to exercise these rights if you die or cannot act',
      'Enter a grievance in the prototype ticket system; the real contact, response mechanism and applicable escalation route must be confirmed before launch'
    ],
    grievanceOfficer: brand.grievanceOfficer,
    children: `Reanderly is only for people aged ${MIN_AGE} or older. We do not knowingly process data of children.`,
    board: 'Applicable complaint escalation routes and effective legal obligations will be confirmed before publication.',
    languages: 'Drafts are available in English and Hindi; translations and additional language access require review.'
  };
}

// Hindi translation: to be checked by a native speaker and the lawyer before launch.
function noticeHi() {
  return {
    lang: 'hi',
    version: NOTICE_VERSION,
    status: 'draft' as const,
    disclaimer: 'केवल नियंत्रित विकास डेमो। प्रकाशन से पहले संचालक, डेटा संसाधकों, डेटा रखने की अवधि, सुरक्षा और अधिकारों से जुड़े विवरण की पुष्टि और कानूनी समीक्षा आवश्यक है। संवेदनशील या महत्वपूर्ण डेटा न भेजें।',
    fiduciary: { name: brand.legalEntity, address: brand.address, contact: brand.supportEmail },
    dataWeCollect: [
      'नाम, ईमेल पता और साइन-इन जानकारी (यदि कॉन्फ़िगर किया गया हो, Google खाते की पहचान और मूल प्रोफ़ाइल)',
      `एक हाँ/ना घोषणा कि आपकी आयु ${MIN_AGE} वर्ष या उससे अधिक है (हम आपकी जन्मतिथि संग्रहीत नहीं करते)`,
      'Cloud Drive में रखी आपकी फ़ाइलें और आपके बनाए प्रोजेक्ट',
      'सत्र और रेंडर का इतिहास: कौन सा ऐप, कब, कितनी देर, कितना खर्च',
      'वॉलेट बैलेंस और भुगतान संदर्भ। भुगतान डेमो या सैंडबॉक्स में हो सकते हैं; कार्ड और UPI की गोपनीय जानकारी Reanderly को न भेजें।',
      'सहमति के विकल्प, नीति की पुष्टि, सेटिंग और सहायता अनुरोध तथा उनकी तारीखें'
    ],
    purposes: purposes('hi'),
    retention: [
      'डेमो खाते और फ़ाइलें कॉन्फ़िगर किए गए संग्रहण में रखी जाती हैं। खाता हटाने और निष्क्रिय खाते हटाने का प्रोटोटाइप है, लेकिन प्रदाता और बैकअप के डेटा हटाने की पुष्टि बाकी है।',
      'खाता हटाने पर कुछ भुगतान और सहमति रिकॉर्ड छद्मनाम के साथ रखे जाते हैं। स्वीकृत अवधियाँ और कानूनी आवश्यकताएँ सार्वजनिक लॉन्च से पहले तय की जाएँगी।'
    ],
    processors: [
      'विकास डेमो स्थानीय रिकॉर्ड, फ़ाइल संग्रहण और ईमेल आउटबॉक्स का उपयोग कर सकता है। GPU और भुगतान कार्य सिमुलेटेड हो सकते हैं।',
      'यदि कॉन्फ़िगर किया गया हो, साइन-इन, क्लाउड GPU, संग्रहण, भुगतान और ईमेल में बाहरी प्रदाता शामिल हो सकते हैं। वास्तविक प्रदाताओं और क्षेत्रों की पुष्टि प्रकाशन से पहले आवश्यक है।'
    ],
    whereStored: 'डेटा का स्थान और किसी अंतरराष्ट्रीय स्थानांतरण का विवरण वास्तविक प्रदाता कॉन्फ़िगरेशन पर निर्भर है और अभी तय नहीं है।',
    security: 'प्रोटोटाइप की पहुँच जाँच और स्थानीय संग्रहण वास्तविक उत्पादन सुरक्षा का प्रमाण नहीं हैं। HTTPS, एन्क्रिप्शन, पहुँच लॉग और डेटा अलग रखने की पुष्टि आवश्यक है।',
    withdraw: 'सेटिंग्स › गोपनीयता और डेटा में वैकल्पिक सहमति बदलें। चालू वैकल्पिक प्रसंस्करण के व्यवहार की पुष्टि आवश्यक है।',
    yourRights: [
      'प्रोटोटाइप डेटा सारांश और निर्यात उपयोग करें; वास्तविक डेटा शामिल होने की पुष्टि बाकी है',
      'अपना नाम और ईमेल सुधारें या अपडेट करें',
      'वैकल्पिक सहमति सेटिंग्स में बदलें; सेवा सहमति वापस लेने के लिए खाता हटाने का उपयोग करें',
      'प्रोटोटाइप खाता हटाने की व्यवस्था का उपयोग करें',
      'किसी व्यक्ति को नामित करें जो आपकी मृत्यु या असमर्थता की स्थिति में ये अधिकार उपयोग कर सके',
      'प्रोटोटाइप शिकायत व्यवस्था में अनुरोध दर्ज करें; वास्तविक संपर्क और शिकायत बढ़ाने का मार्ग पुष्टि के बाद प्रकाशित होगा'
    ],
    grievanceOfficer: brand.grievanceOfficer,
    children: `Reanderly केवल ${MIN_AGE} वर्ष या उससे अधिक आयु के लोगों के लिए है। हम जानबूझकर बच्चों का डेटा संसाधित नहीं करते।`,
    board: 'शिकायत बढ़ाने के लागू मार्ग और कानूनी आवश्यकताओं की पुष्टि प्रकाशन से पहले होगी।',
    languages: 'अंग्रेज़ी और हिंदी के मसौदे उपलब्ध हैं; अनुवाद और अन्य भाषाओं की समीक्षा बाकी है।'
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
