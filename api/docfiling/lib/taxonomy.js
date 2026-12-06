// Default, editable document taxonomy. Seeded once per organisation; after
// seeding, rows live in filing_document_types and are edited in Settings.

const C = ['client'];
const P = ['practice'];
const V = ['private'];

const row = (code, label, category, streams, area, aliases = [], dateRule = 'issue_date') => ({
  code, label, category, allowed_streams: streams, destination_area: area, aliases, date_rule: dateRule
});

const SEED_TYPES = [
  row('ct_notice_to_deliver', 'CT notice to deliver', 'Corporation Tax', C, 'Corporation Tax', ['CT603', 'notice to deliver a company tax return']),
  row('ct_reminder', 'CT reminder', 'Corporation Tax', C, 'Corporation Tax', ['corporation tax reminder']),
  row('ct600_receipt', 'CT600 receipt', 'Corporation Tax', C, 'Corporation Tax', ['CT600 acceptance', 'submission receipt']),
  row('ct600_rejection', 'CT600 rejection', 'Corporation Tax', C, 'Corporation Tax', ['CT600 rejected']),
  row('ct_statement', 'CT statement', 'Corporation Tax', C, 'Corporation Tax', ['corporation tax statement']),
  row('ct_refund', 'CT refund', 'Corporation Tax', C, 'Corporation Tax', ['corporation tax repayment']),
  row('ct_interest_penalty', 'CT interest or penalty', 'Corporation Tax', C, 'Corporation Tax', ['late filing penalty CT', 'interest charge']),
  row('ct_enquiry', 'CT enquiry', 'Corporation Tax', C, 'Corporation Tax', ['compliance check', 'enquiry notice']),
  row('vat_reminder', 'VAT reminder', 'VAT', C, 'VAT', ['VAT return due']),
  row('vat_receipt', 'VAT return receipt', 'VAT', C, 'VAT', ['VAT submission receipt']),
  row('vat_statement', 'VAT statement', 'VAT', C, 'VAT', ['VAT account statement']),
  row('vat_assessment', 'VAT assessment', 'VAT', C, 'VAT', ['VAT central assessment']),
  row('vat_refund', 'VAT refund', 'VAT', C, 'VAT', ['VAT repayment']),
  row('vat_penalty', 'VAT penalty', 'VAT', C, 'VAT', ['VAT penalty points', 'VAT surcharge']),
  row('paye_nic_correspondence', 'PAYE and NIC correspondence', 'PAYE and NIC', C, 'Payroll', ['PAYE', 'national insurance', 'employer reference']),
  row('paye_penalty', 'PAYE penalty', 'PAYE and NIC', C, 'Payroll', ['late filing penalty PAYE']),
  row('sa_notice_to_file', 'SA notice to file', 'Self Assessment', C, 'Self Assessment', ['SA316', 'notice to complete a tax return']),
  row('sa_statement', 'SA statement', 'Self Assessment', C, 'Self Assessment', ['self assessment statement', 'SA300']),
  row('sa_penalty', 'SA penalty', 'Self Assessment', C, 'Self Assessment', ['self assessment late filing penalty']),
  row('sa_refund', 'SA refund', 'Self Assessment', C, 'Self Assessment', ['self assessment repayment']),
  row('tax_code_notice', 'Tax code notice', 'Self Assessment', C, 'Tax Codes', ['P2', 'PAYE coding notice']),
  row('pension_correspondence', 'Pension correspondence', 'Pensions', C, 'Pensions', ['auto enrolment', 'declaration of compliance', 'The Pensions Regulator']),
  row('ch_accounts_reminder', 'Companies House accounts reminder', 'Companies House', C, 'Companies House', ['accounts due reminder']),
  row('ch_cs_reminder', 'Confirmation statement reminder', 'Companies House', C, 'Companies House', ['CS01 reminder']),
  row('ch_filing_confirmation', 'Companies House filing confirmation', 'Companies House', C, 'Companies House', ['filing accepted']),
  row('ch_filing_rejection', 'Companies House filing rejection', 'Companies House', C, 'Companies House', ['filing rejected']),
  row('ch_late_filing_penalty', 'Companies House late filing penalty', 'Companies House', C, 'Companies House', ['LFP']),
  row('ch_officer_psc_notice', 'Director or PSC notice', 'Companies House', C, 'Companies House', ['persons with significant control', 'director appointment']),
  row('ch_strike_off', 'Strike-off notice', 'Companies House', C, 'Companies House', ['DS01', 'first gazette', 'compulsory strike off']),
  row('client_business_record', 'Business record', 'General', C, 'General'),
  row('practice_correspondence', 'Practice correspondence', 'Practice', P, 'Correspondence'),
  row('agent_authorisation', 'Agent authorisation', 'Practice', P, 'Agent Authorisations', ['64-8', 'agent authorisation code']),
  row('regulator_aml', 'AML supervision', 'Practice', P, 'Regulatory', ['anti-money laundering', 'supervisory body']),
  row('regulator_acca', 'ACCA correspondence', 'Practice', P, 'Regulatory', ['ACCA', 'practising certificate']),
  row('regulator_ico', 'ICO correspondence', 'Practice', P, 'Regulatory', ['ICO', 'data protection fee']),
  row('practice_operations', 'Practice operations', 'Practice', P, 'Operations', ['insurance', 'software subscription']),
  row('private_personal_record', 'Personal record', 'Private', V, 'Personal')
];

function seedRowsFor(orgId) {
  return SEED_TYPES.map((t, i) => ({
    org_id: orgId,
    ...t,
    filename_template: '{date} - {party} - {type} - {ref}',
    enabled: true,
    sort_order: (i + 1) * 10,
    is_seed: true
  }));
}

module.exports = { SEED_TYPES, seedRowsFor };
