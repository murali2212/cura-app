import { randomUUID } from 'node:crypto';

/**
 * Version all visible policy text together. This is an INTERNAL DEMO DRAFT,
 * not a licensed service contract. Deliberately cannot be enabled by an env
 * variable or a client flag: public launch requires reviewed, approved text.
 */
export const POLICY_VERSION = '2026-12-27-draft-1';
export const POLICY_STATUS: 'draft' | 'approved' = 'draft';
export interface PolicyDocument {
  id: string;
  title: string;
  paragraphs: string[];
}
export interface PolicyManifest {
  version: string;
  status: 'draft' | 'approved';
  summary: string;
  operator: { name: string; contact: string; registeredAddress: string };
  publicationBlockers: string[];
  documents: PolicyDocument[];
}
const manifest: PolicyManifest = {
  version: POLICY_VERSION,
  status: POLICY_STATUS,
  summary: 'For a controlled Reanderly development demo only. These drafts explain the prototype and proposed service; they are not final Terms of Service or proof of legal compliance. Do not use this demo for important personal data, real purchases, or business-critical workloads.',
  operator: {
    name: '[Legal operator not yet confirmed]',
    contact: '[Verified support and grievance contact not yet confirmed]',
    registeredAddress: '[Registered address not yet confirmed]'
  },
  publicationBlockers: [
    'Confirm the actual legal operator, registered address, support/grievance contact, applicable user locations and approved age eligibility.',
    'Verify the real deployed data flow, processors, regions, transfer conditions, security controls, retention/backups/deletion and response processes.',
    'Obtain written rights for cloud/commercial software use, streaming and third-party components; verify the approved app images and versions.',
    'Confirm live pricing, taxes, hourly billing units, cancellation, refund and outage rules; validate merchant onboarding and provider agreements.',
    'Review the full terms and notices with qualified legal counsel; publish versioned final policy documents on the verified public domain before public launch.'
  ],
  documents: [
    {
      id: 'terms', title: 'Terms of Service',
      paragraphs: [
        'This is a restricted test of a proposed remote GPU workspace. Access is limited to authorized testers who are at least 18 years old. Do not use the demo in place of production computing or storage.',
        'Features, availability, application versions and GPU capacity depend on actual infrastructure and software rights. A simulated session is not a live workstation, and a successful VM creation alone is not proof that the selected application is ready to stream.',
        'Keep your account and credentials secure. Use only projects, files and software that you own or have permission to use. You remain responsible for copies of important files.',
        'Before public launch, the operator must finalize access eligibility, service scope, charges, suspension/termination, customer intellectual property, limits and remedies, governing law, dispute procedure and notice of changes. Acknowledging this draft does not accept binding customer terms.'
      ]
    },
    {
      id: 'privacy', title: 'Privacy Policy',
      paragraphs: [
        'The prototype may process your name, email, sign-in information, adult eligibility declaration, project and uploaded file contents, session/render history, wallet and payment references, consent records, settings and support requests to provide and administer the requested workspace.',
        'Where Google sign-in has been configured, Google verifies identity and shares account identifiers and basic profile information needed to sign in. This does not authorize access to Google Drive, contacts or Gmail. Do not send provider credentials or sign-in codes in projects, logs or support requests.',
        'The development implementation can store account records in a local JSON database, files on local disk or configured object storage, and sign-in email in a local outbox. GPU/payment operations may be simulated. Provider identity, region and data-transfer terms must reflect the actual deployed environment. We make no promise here that all processing is in India, all files are encrypted, or all access is logged.',
        'The app provides privacy notices, consent controls, data export, account correction and deletion pathways. Test accounts use an eligibility check without storing date of birth. Optional product emails and analytics are distinct from service consent; implementation and actual processors require verification. Complaints may be entered into a local ticket workflow; a verified contact and staffed response process must be established.',
        'Before production, finalize the data inventory, lawful basis/purposes, sharing and processors, transfers, rights requests, retention, deletion/backup behavior, security, incident process, children policy, contact details and translations. This draft is not a claim of compliance.'
      ]
    },
    {
      id: 'acceptable-use', title: 'Acceptable Use Policy',
      paragraphs: [
        'Use only authorized accounts, licensed applications, permitted files and designated test resources. Do not access another user’s account, network, VM or files without authorization.',
        'Do not use resources for unlawful activity, infringement, malware, credential theft, unauthorized scanning, deliberate service disruption, evasion of usage limits or other abusive workloads.',
        'Suspected abuse should be reported through the verified support/abuse channel when configured. The operator must define proportionate response and appeal procedures, including handling of data after any suspension.'
      ]
    },
    {
      id: 'billing', title: 'Billing, Payment, Cancellation and Refund Policy',
      paragraphs: [
        'Amounts in a simulated wallet, gateway sandbox or test entitlement are not real purchases or redeemable cash. Confirm whether an operation is explicitly marked as simulated or sandbox before using it. This draft does not authorize live payment.',
        'A paid launch will require a confirmed quote, currency, tax and fee disclosure, billing increments, applicable compute/storage/egress charges and clearly explained start/stop meter. Stopping a VM may not stop all provider charges.',
        'Before real payments are enabled, finalize failed-payment treatment, cancellations, refunds, expiry, reconciliation and dispute handling. Do not infer a refund policy or guaranteed credit return from a test workflow.'
      ]
    },
    {
      id: 'retention', title: 'Data Retention, Export and Account Deletion',
      paragraphs: [
        'Demo account and file data remain in the configured development storage until removed. The current app includes deletion and inactivity workflows, but full provider and backup deletion has not been validated. Keep independent copies of your files.',
        'The deletion flow is intended to end a session, remove files and project data, close the account, and retain certain pseudonymized records. Pseudonymization is not necessarily anonymization. Account deletion, data export, backup retention and records that must be kept need end-to-end testing and a verified, approved retention schedule.',
        'A future release must specify retention periods by data category, file portability, deletion response times, vendor deletion evidence and any legitimate legal or security exceptions.'
      ]
    },
    {
      id: 'availability', title: 'Service Availability and Support',
      paragraphs: [
        'This demo offers no uptime, response-time, performance or availability guarantee. Provisioning, internet connectivity, GPU capacity and vendor availability may interrupt work. Save files before ending sessions.',
        'The operator must publish accurate support channels, availability commitments (if any), maintenance/outage procedures and remedies once support staffing and provider contracts are confirmed. The test grievance/ticket system is not proof of a working escalation channel.'
      ]
    },
    {
      id: 'licensing', title: 'Software Licensing and Third-Party Services',
      paragraphs: [
        'Application names identify potentially supported software, not an affiliation, endorsement or guarantee of current availability. The catalog alone does not establish that the application is installed, licensed or executable.',
        'Use only permitted application versions and licenses. Third-party hosting, OS, GPU-driver, remote streaming and application licenses may impose separate terms. Confirm commercial and shared-workspace rights before enabling applications other than an approved test image.',
        'Supply applicable open-source notices, third-party license terms, trademarks, data-processing arrangements and provider disclosures before public availability.'
      ]
    },
    {
      id: 'cookies', title: 'Cookies, Local Storage and Analytics',
      paragraphs: [
        'The current desktop/web prototype may keep sign-in state and preferences in local client storage. These items support account and app functionality. Shared devices should be signed out after use.',
        'Optional analytics preferences do not prove that a production analytics service is connected. Before any optional tracking or analytics is enabled, disclose the actual tools, purposes, access, retention and controls, and obtain any required choice.'
      ]
    },
    {
      id: 'security', title: 'Security Disclosure and Abuse Reporting',
      paragraphs: [
        'Treat this development demo as not suitable for sensitive or high-risk data. Never submit production passwords, API keys, payment card details or private files in bug reports.',
        'Report suspected incidents privately to the operator using the verified reporting channel when available. Do not attempt to access third-party data or test infrastructure beyond your explicit authorization.',
        'The final security policy must define a monitored channel, triage and escalation, vulnerability handling, incident notifications, and provider responsibilities based on tested operational procedures.'
      ]
    }
  ]
};
export function policyManifest(): PolicyManifest {
  return structuredClone(manifest);
}

export interface PolicyAcknowledgement {
  id: string;
  userId: string;
  version: string;
  kind: 'demo_acknowledgement';
  at: string;
}
export class PolicyAcknowledgementError extends Error {
  constructor(readonly status: 400 | 409, readonly code: 'invalid_acknowledgement' | 'policy_version_changed', message: string) {
    super(message);
  }
}
export function listPolicyAcknowledgements(records: readonly PolicyAcknowledgement[], userId: string): PolicyAcknowledgement[] {
  return records.filter((item) => item.userId === userId).map((item) => ({ ...item }));
}
/** Explicitly record ONLY an authenticated user's acknowledgement of this draft. */
export function recordPolicyAcknowledgement(
  records: PolicyAcknowledgement[],
  userId: string,
  body: unknown
): { record: PolicyAcknowledgement; created: boolean } {
  if (!userId || !body || typeof body !== 'object' || Array.isArray(body)) {
    throw new PolicyAcknowledgementError(400, 'invalid_acknowledgement', 'Explicit draft acknowledgement is required.');
  }
  const submitted = body as { version?: unknown; acknowledged?: unknown };
  if (submitted.acknowledged !== true || typeof submitted.version !== 'string') {
    throw new PolicyAcknowledgementError(400, 'invalid_acknowledgement', 'Explicit draft acknowledgement is required.');
  }
  if (submitted.version !== POLICY_VERSION) {
    throw new PolicyAcknowledgementError(409, 'policy_version_changed', 'These policies have changed. Review the current draft before acknowledging.');
  }
  const existing = records.find((item) => item.userId === userId && item.version === POLICY_VERSION && item.kind === 'demo_acknowledgement');
  if (existing) return { record: { ...existing }, created: false };
  const record: PolicyAcknowledgement = { id: randomUUID(), userId, version: POLICY_VERSION, kind: 'demo_acknowledgement', at: new Date().toISOString() };
  records.push(record);
  return { record: { ...record }, created: true };
}
