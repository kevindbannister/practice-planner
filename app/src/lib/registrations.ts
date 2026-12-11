// New registrations for clients (VAT, CIS, PAYE, Self Assessment and the rest): what each one asks for, the documents
// to gather, the tests and deadlines that apply, and what comes back. A registration is one of these types for one
// client: the answers start from the client record, the gaps can be put to the client as a form, and when the
// reference arrives it can be written back to the client.
//
// The figures and time limits are the rules as the planner knows them (2026). HMRC and the other bodies change them:
// each type links to the official page, which wins over anything here.
import { Field as FormField, FieldType } from "./forms";
import { Row } from "./schema";

export type Kind = "Ltd" | "LLP" | "Individual" | "Partnership" | "Trust";
export const ALL_KINDS: Kind[] = ["Ltd", "LLP", "Individual", "Partnership", "Trust"];

export type RegField = {
  id: string; label: string; type: FieldType; required?: boolean; options?: string[]; help?: string;
  /** Client record field it starts from (and can be saved back to). */
  prefill?: string; save?: boolean;
  /** Only for these kinds of client. */
  who?: Kind[];
  /** Only when another answer is this value. */
  when?: { id: string; is: string[] };
  /** For the practice to answer, not the client (a scheme choice, who submits). */
  practice?: boolean;
};
export type RegSection = { title: string; fields: RegField[] };
export type RegResult = { id: string; label: string; type?: "text" | "date"; clientField?: string };
export type RegType = {
  key: string; name: string; short: string; body: "HMRC" | "Companies House" | "The Pensions Regulator" | "ICO";
  who: Kind[]; summary: string; when: string; source: string; how: string;
  sections: RegSection[]; docs: string[]; results: RegResult[]; after: string[];
  /** Other registrations this one usually needs first. */
  needs?: { type: string; unless: (client: Row) => boolean; why: string }[];
};

const q = (id: string, label: string, type: FieldType, o: Omit<RegField, "id" | "label" | "type"> = {}): RegField => ({ id, label, type, ...o });
const yes = (id: string) => ({ id, is: ["Yes"] });

export const VAT_THRESHOLD = 90000;
export const VAT_DEREG_THRESHOLD = 88000;
export const CIS_GPS = { perPerson: 30000, whole: 100000 };
export const MTD_ITSA_STEPS: { from: string; over: number }[] = [{ from: "2026-04-06", over: 50000 }, { from: "2027-04-06", over: 30000 }, { from: "2028-04-06", over: 20000 }];

// ------------------------------------------------------------------ shared blocks

const person = (p = "p", who?: Kind[]): RegField[] => [
  q(`${p}name`, "Full legal name", "text", { required: true, prefill: who?.includes("Individual") ? "Title" : undefined, who }),
  q(`${p}dob`, "Date of birth", "date", { required: true, prefill: "DateOfBirth", save: true, who }),
  q(`${p}nino`, "National Insurance number", "text", { required: true, prefill: "NINumber", save: true, help: "Two letters, six numbers, one letter (QQ123456C).", who }),
  q(`${p}home`, "Home address and postcode", "longtext", { required: true, prefill: "HomeAddress", save: true, who }),
  q(`${p}phone`, "Phone number", "text", { required: true, prefill: "Mobile", save: true, who }),
  q(`${p}email`, "Email address", "text", { required: true, prefill: "Email", save: true, who }),
];
const company: RegField[] = [
  q("coname", "Company name", "text", { required: true, prefill: "Title" }),
  q("crn", "Company registration number", "text", { required: true, prefill: "CompanyNumber", save: true }),
  q("ctutr", "Company UTR (Corporation Tax)", "text", { prefill: "CTUTR", save: true, help: "Ten digits, sent to the registered office after incorporation." }),
  q("incorp", "Date of incorporation", "date", { prefill: "Incorporated", save: true }),
  q("regoffice", "Registered office address", "longtext", { required: true, prefill: "RegisteredOffice", save: true }),
];
const business: RegField[] = [
  q("trading", "Trading name (if different)", "text", { prefill: "TradingName", save: true }),
  q("activity", "What the business does", "longtext", { required: true, prefill: "BusinessActivity", save: true, help: "In plain words; HMRC matches it to a trade classification (SIC) code." }),
  q("sic", "SIC code(s), if known", "text", { prefill: "SIC" }),
  q("bizaddr", "Business address (where the business is run from)", "longtext", { required: true, prefill: "TradingAddress", save: true }),
  q("website", "Website", "text", { prefill: "Website", save: true }),
];
const bank: RegField[] = [
  q("bankname", "Business bank account name", "text"),
  q("sortcode", "Sort code", "text"),
  q("account", "Account number", "text"),
];
const declare = q("declare", "I confirm the information given is true and complete", "tick", { required: true });
const agent = q("agentok", "We have the client's authority to act for them on this (engagement letter signed / authorisation in place)", "yesno", { required: true, practice: true });

// ------------------------------------------------------------------ the registrations

export const REG_TYPES: RegType[] = [
  {
    key: "vat", name: "VAT registration", short: "VAT", body: "HMRC", who: ALL_KINDS,
    summary: "Register a business for VAT (the online VAT1). Compulsory once taxable turnover goes over the threshold; voluntary below it.",
    when: `Compulsory if taxable turnover in the last 12 months went over £${VAT_THRESHOLD.toLocaleString("en-GB")}: tell HMRC within 30 days of the end of the month it went over, and you are registered from the first day of the second month after. Also compulsory if you expect to go over it in the next 30 days alone: register by the end of those 30 days.`,
    source: "https://www.gov.uk/vat-registration", how: "Online through the agent services account or the client's business tax account. Partnerships also give each partner's details (VAT2).",
    sections: [
      { title: "Why register", fields: [
        q("reason", "Why are they registering?", "choice", { required: true, practice: true, options: ["Over the threshold in the last 12 months", "Expect to go over in the next 30 days", "Voluntary", "Taking over a VAT-registered business (going concern)", "Intending to trade (not trading yet)"] }),
        q("exceeded", "The month taxable turnover went over the threshold (any day in that month)", "date", { required: true, when: { id: "reason", is: ["Over the threshold in the last 12 months"] } }),
        q("expected", "The date they realised they would go over in the next 30 days", "date", { required: true, when: { id: "reason", is: ["Expect to go over in the next 30 days"] } }),
        q("wanted", "Registration date wanted", "date", { help: "For a voluntary registration this can be up to 4 years back, if VAT can be reclaimed on what was bought.", when: { id: "reason", is: ["Voluntary", "Intending to trade (not trading yet)"] } }),
        q("prevowner", "Previous owner's name and VAT number", "longtext", { required: true, when: { id: "reason", is: ["Taking over a VAT-registered business (going concern)"] } }),
        q("keepnum", "Keep the previous owner's VAT number?", "yesno", { when: { id: "reason", is: ["Taking over a VAT-registered business (going concern)"] } }),
      ] },
      { title: "The business", fields: [...company.map((f) => ({ ...f, who: ["Ltd", "LLP"] as Kind[] })), ...business, q("started", "Date the business started trading", "date", { required: true })] },
      { title: "The person responsible", fields: [
        ...person("p", ["Individual", "Partnership", "Trust"]),
        q("dirname", "Director's full name", "text", { required: true, who: ["Ltd", "LLP"] }),
        q("dirnino", "Director's National Insurance number", "text", { who: ["Ltd", "LLP"] }),
        q("dirdob", "Director's date of birth", "date", { who: ["Ltd", "LLP"] }),
        q("partners", "Each partner: name, date of birth, NI number, UTR and home address", "longtext", { required: true, who: ["Partnership"], help: "These go on the VAT2 partnership details." }),
        q("idproof", "Identity documents to hand (passport, driving licence, or other)", "text", { help: "HMRC can ask for ID details, especially if there's no NI number." }),
      ] },
      { title: "Turnover and trade", fields: [
        q("past12", "Taxable turnover in the last 12 months (£)", "number", { required: true }),
        q("next12", "Expected taxable turnover in the next 12 months (£)", "number", { required: true }),
        q("zero", "Are most sales zero-rated (food, children's clothes, books...)?", "yesno", { help: "If so they can ask not to register (an exception)." }),
        q("eu", "Will they buy from or sell to other countries?", "yesno", { required: true }),
        q("eudetail", "Which goods or services, and roughly how much a year", "longtext", { when: yes("eu") }),
        q("land", "Does the business buy, sell or let land or buildings?", "yesno", { required: true }),
        q("assoc", "Any other businesses run by the same people in the last 2 years?", "yesno", { required: true }),
        q("assocdetail", "Their names and VAT numbers", "longtext", { when: yes("assoc") }),
        q("prevvat", "Has the business or owner been VAT registered before? If so, the old VAT number", "text"),
      ] },
      { title: "Bank and schemes", fields: [
        ...bank,
        q("scheme", "Accounting scheme", "choice", { practice: true, options: ["Standard", "Flat Rate Scheme", "Cash accounting", "Annual accounting"], help: "Flat Rate and Annual accounting are for taxable turnover up to £150,000; cash accounting up to £1.35 million." }),
        q("flatcat", "Flat Rate sector and percentage", "text", { practice: true, when: { id: "scheme", is: ["Flat Rate Scheme"] } }),
        q("stagger", "Return quarters wanted (if any preference)", "choice", { practice: true, options: ["No preference", "Mar / Jun / Sep / Dec", "Jan / Apr / Jul / Oct", "Feb / May / Aug / Nov", "Monthly (repayment trader)"] }),
        agent, declare,
      ] },
    ],
    docs: ["Sales and purchase figures for the last 12 months (to show the turnover and the date it went over)", "Bank account details", "Company incorporation certificate (companies)", "Each partner's details (partnerships, VAT2)", "Identity documents if HMRC asks", "Going concern: the sale agreement and previous owner's VAT number"],
    results: [{ id: "vatnumber", label: "VAT number", clientField: "VATNumber" }, { id: "effective", label: "Registered from (effective date)", type: "date", clientField: "VATRegistered" }, { id: "firstreturn", label: "First return period ends", type: "date" }],
    after: ["Set up a VAT service and its returns on the client", "Check Making Tax Digital for VAT is in place (new registrations are signed up automatically)", "Tell the client to charge VAT from the effective date and update their invoices", "Ask for the agent authorisation if not already in place"],
  },
  {
    key: "cis-sub", name: "CIS registration: subcontractor", short: "CIS subcontractor", body: "HMRC", who: ["Individual", "Partnership", "Ltd", "LLP"],
    summary: "Register a subcontractor under the Construction Industry Scheme so contractors deduct 20% rather than 30%, or apply for gross payment status (no deductions).",
    when: "Before they start getting paid for construction work by a contractor. A sole trader needs a Self Assessment UTR first. Gross payment status needs the business, turnover and compliance tests met.",
    source: "https://www.gov.uk/what-you-must-do-as-a-cis-subcontractor", how: "Sole traders and partners online with their Government Gateway (after Self Assessment registration); companies and partnerships online or by calling the CIS helpline. Gross payment status is applied for online or by phone.",
    needs: [{ type: "sa-self", unless: (c) => !!String(c.UTR || "").trim() || c.Kind !== "Individual", why: "A sole trader needs a Self Assessment UTR before registering for CIS." }],
    sections: [
      { title: "Who is registering", fields: [
        ...person("p", ["Individual"]), q("utr", "Self Assessment UTR", "text", { required: true, prefill: "UTR", save: true, who: ["Individual"] }),
        ...company.map((f) => ({ ...f, who: ["Ltd", "LLP"] as Kind[] })),
        q("pname", "Partnership name", "text", { required: true, prefill: "Title", who: ["Partnership"] }),
        q("putr", "Partnership UTR", "text", { required: true, prefill: "UTR", who: ["Partnership"] }),
        q("nominated", "Nominated partner: name, NI number and UTR", "longtext", { required: true, who: ["Partnership"] }),
      ] },
      { title: "The business", fields: [...business, q("started", "Date they started (or will start) construction work", "date", { required: true }), q("contractor", "Main contractor(s) they will work for", "longtext")] },
      { title: "Gross payment status", fields: [
        q("gross", "Apply for gross payment status (paid with no deductions)?", "yesno", { required: true, practice: true }),
        q("turnover", "Net construction turnover in the last 12 months, excluding VAT and materials (£)", "number", { required: true, when: yes("gross") }),
        q("people", "Number of partners or directors (and shareholders of a close company)", "number", { when: yes("gross") }),
        q("bankacc", "Does the business have a UK bank account used for the construction work?", "yesno", { required: true, when: yes("gross") }),
        q("ontime", "All tax returns and payments made on time in the last 12 months (including VAT and PAYE)?", "yesno", { required: true, when: yes("gross"), help: "The compliance test. A few small late payments can be allowed; check HMRC's list." }),
        q("evidence", "Evidence of turnover to hand (invoices, bank statements, accounts)", "longtext", { when: yes("gross") }),
      ] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["Self Assessment UTR (sole traders) or company UTR", "National Insurance number", "Company registration number (companies)", "For gross payment status: 12 months of invoices or accounts showing construction turnover, and bank statements"],
    results: [{ id: "status", label: "CIS status given", type: "text" }, { id: "regdate", label: "Registered on", type: "date" }],
    after: ["Give the subcontractor's UTR and NI number to each contractor so they can verify them", "Keep monthly payment and deduction statements for the tax return", "Diary a review of gross payment status (HMRC checks it each year)"],
  },
  {
    key: "cis-con", name: "CIS registration: contractor", short: "CIS contractor", body: "HMRC", who: ["Ltd", "LLP", "Individual", "Partnership"],
    summary: "Register a business that pays subcontractors for construction work. Contractors register as an employer (PAYE) and are set up for CIS on that scheme.",
    when: "Before taking on the first subcontractor. Then verify each subcontractor and file a monthly return by the 19th.",
    source: "https://www.gov.uk/what-you-must-do-as-a-cis-contractor", how: "Through the PAYE employer registration, answering yes to paying subcontractors (or add CIS to an existing PAYE scheme through the helpline).",
    sections: [
      { title: "The business", fields: [...company.map((f) => ({ ...f, who: ["Ltd", "LLP"] as Kind[] })), ...person("p", ["Individual", "Partnership"]), ...business] },
      { title: "Construction work", fields: [
        q("firstsub", "Date the first subcontractor will be paid", "date", { required: true }),
        q("subs", "How many subcontractors they expect to use", "number"),
        q("spend", "Is it a business whose own construction spend is over £3 million a year (a deemed contractor)?", "yesno"),
        q("haspaye", "Does the business already have a PAYE scheme?", "yesno", { required: true }),
        q("payeref", "Employer PAYE reference", "text", { prefill: "PAYERef", when: yes("haspaye") }),
        q("employees", "Will they also have employees?", "yesno", { required: true }),
      ] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["Company registration number and UTR", "Owner or director NI numbers", "Expected first payment date to a subcontractor"],
    results: [{ id: "payeref", label: "Employer PAYE reference", clientField: "PAYERef" }, { id: "aoref", label: "Accounts Office reference", clientField: "AccountsOfficeRef" }, { id: "regdate", label: "CIS start date", type: "date", clientField: "CISRegistered" }],
    after: ["Mark the client as a CIS contractor and add the CIS service (monthly returns by the 19th)", "Verify each subcontractor with HMRC before paying them", "Set up nil return reminders for months with no payments"],
  },
  {
    key: "paye", name: "PAYE employer registration", short: "PAYE", body: "HMRC", who: ALL_KINDS,
    summary: "Register as an employer to run payroll. A limited company with a director taking a salary usually needs this too.",
    when: "Before the first payday, but no more than 2 months before it. It can take up to 5 working days to get the references (longer at busy times).",
    source: "https://www.gov.uk/register-employer", how: "Online through the agent services account or the client's business tax account.",
    sections: [
      { title: "The employer", fields: [...company.map((f) => ({ ...f, who: ["Ltd", "LLP"] as Kind[] })), ...person("p", ["Individual", "Partnership", "Trust"]), q("utr", "Self Assessment UTR", "text", { prefill: "UTR", who: ["Individual", "Partnership"] }), ...business] },
      { title: "Director (companies)", fields: [
        q("dirname", "Director's full name", "text", { required: true, who: ["Ltd", "LLP"] }), q("dirnino", "Director's National Insurance number", "text", { required: true, who: ["Ltd", "LLP"] }),
        q("dirhome", "Director's home address", "longtext", { who: ["Ltd", "LLP"] }), q("dirphone", "Director's phone number", "text", { who: ["Ltd", "LLP"] }),
      ] },
      { title: "Payroll", fields: [
        q("firstpay", "Date of the first payday", "date", { required: true }),
        q("staff", "Number of employees (including directors on the payroll)", "number", { required: true }),
        q("directorsonly", "Directors only, no other employees?", "yesno"),
        q("overlel", "Will anyone be paid at or above the Lower Earnings Limit, or have a second job or pension?", "yesno", { required: true }),
        q("benefits", "Will there be taxable benefits or expenses (company car, health cover)?", "yesno"),
        q("cis", "Will the business pay construction subcontractors (CIS)?", "yesno", { required: true }),
        q("freq", "How often will people be paid?", "choice", { options: ["Monthly", "Four-weekly", "Fortnightly", "Weekly"] }),
        q("software", "Payroll software to be used", "text", { practice: true }),
      ] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["Company registration number and UTR", "Director's NI number and address", "Each employee's P45 or starter checklist", "First pay date and pay frequency"],
    results: [{ id: "payeref", label: "Employer PAYE reference", clientField: "PAYERef" }, { id: "aoref", label: "Accounts Office reference", clientField: "AccountsOfficeRef" }],
    after: ["Set up the payroll scheme and add the payroll service", "Workplace pension: start the employer duties (see the pension registration)", "Ask for the PAYE agent authorisation", "Employers' liability insurance if they have employees"],
  },
  {
    key: "sa-self", name: "Self Assessment: self-employed", short: "Self Assessment (sole trader)", body: "HMRC", who: ["Individual"],
    summary: "Register a sole trader for Self Assessment and Class 2/4 National Insurance. Gives them a UTR.",
    when: "By 5 October after the end of the tax year they started (for example by 5 October 2027 if they started between 6 April 2026 and 5 April 2027). The UTR arrives by post in about 15 working days.",
    source: "https://www.gov.uk/register-for-self-assessment", how: "Online (the form for self-employed people), by the client or by the practice as their agent.",
    sections: [
      { title: "About them", fields: [...person("p"), q("utr", "Existing UTR, if they've had one before", "text", { prefill: "UTR", save: true })] },
      { title: "The business", fields: [...business, q("started", "Date they started self-employment", "date", { required: true }), q("yearend", "Accounting date they will use", "text", { prefill: "YearEnd", help: "Most use 5 April or 31 March (basis periods now follow the tax year)." }), q("partner", "Is it a partnership instead of on their own?", "yesno")] },
      { title: "Other income", fields: [q("employed", "Are they also employed?", "yesno"), q("other", "Any other income (property, dividends, foreign income)?", "longtext"), q("mtd", "Expected income from self-employment and property in a year (£)", "number", { help: "Over £50,000 (from April 2026), £30,000 (2027) or £20,000 (2028) means Making Tax Digital for Income Tax." })] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["National Insurance number", "Date the business started", "Business address and description"],
    results: [{ id: "utr", label: "Self Assessment UTR", clientField: "UTR" }, { id: "regdate", label: "Registered on", type: "date" }],
    after: ["Add the Self Assessment service and the first return", "Ask for the SA agent authorisation (64-8 or online) if not done", "Check whether Making Tax Digital for Income Tax applies", "Set up a payments on account reminder"],
  },
  {
    key: "sa-ind", name: "Self Assessment: not self-employed", short: "Self Assessment (SA1)", body: "HMRC", who: ["Individual"],
    summary: "Register someone who needs a tax return but isn't self-employed: landlords, company directors, high earners, foreign income, capital gains, High Income Child Benefit Charge.",
    when: "By 5 October after the end of the tax year they need a return for.",
    source: "https://www.gov.uk/register-for-self-assessment", how: "Online form SA1 with the client's Government Gateway, or by the practice as agent.",
    sections: [
      { title: "About them", fields: person("p") },
      { title: "Why they need a return", fields: [
        q("reason", "Main reason", "choice", { required: true, options: ["Property income", "Company director", "Income over £150,000", "Foreign income", "Capital gains", "High Income Child Benefit Charge", "Untaxed income or savings", "Other"] }),
        q("taxyear", "First tax year a return is needed for (for example 2026-27)", "text", { required: true }),
        q("detail", "Details", "longtext"),
      ] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["National Insurance number", "Details of the income that needs reporting"],
    results: [{ id: "utr", label: "Self Assessment UTR", clientField: "UTR" }],
    after: ["Add the Self Assessment service", "Ask for the SA agent authorisation if not done"],
  },
  {
    key: "partnership", name: "Partnership registration", short: "Partnership (SA400)", body: "HMRC", who: ["Partnership", "Individual"],
    summary: "Register a new partnership (SA400) and each partner (SA401). The nominated partner files the partnership return.",
    when: "By 5 October after the end of the tax year the partnership started.",
    source: "https://www.gov.uk/register-for-self-assessment", how: "Online for the nominated partner, or forms SA400 and SA401.",
    sections: [
      { title: "The partnership", fields: [q("pname", "Partnership name", "text", { required: true, prefill: "Title" }), ...business, q("started", "Date the partnership started", "date", { required: true })] },
      { title: "Nominated partner", fields: [...person("n"), q("nutr", "Nominated partner's UTR, if they have one", "text", { prefill: "UTR" })] },
      { title: "Other partners", fields: [q("partners", "Each other partner: name, date of birth, NI number, UTR (if any), address and date they joined", "longtext", { required: true }), q("shares", "Profit-sharing ratio", "text")] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["Partnership agreement (if any)", "Each partner's NI number and address"],
    results: [{ id: "putr", label: "Partnership UTR", clientField: "UTR" }],
    after: ["Add the partnership return service (SA800)", "Check each partner has their own Self Assessment record"],
  },
  {
    key: "ct", name: "Corporation Tax: company now trading", short: "Corporation Tax", body: "HMRC", who: ["Ltd"],
    summary: "Tell HMRC a new company has started business activity (trading, buying, selling, employing, renting), so its first accounting period is set.",
    when: "Within 3 months of starting any business activity. The company's UTR is sent to the registered office soon after incorporation and is needed first.",
    source: "https://www.gov.uk/limited-company-formation/set-up-your-company-for-corporation-tax", how: "Online with the company's UTR, through HMRC's services.",
    sections: [
      { title: "The company", fields: [...company.map((f) => (f.id === "ctutr" ? { ...f, required: true } : f)), ...business] },
      { title: "Activity", fields: [
        q("started", "Date business activity started", "date", { required: true }),
        q("yearend", "Accounting reference date (year end)", "text", { prefill: "YearEnd", save: true, help: "Companies House sets it to the end of the month of incorporation unless changed." }),
        q("employees", "Will it employ anyone (including directors on the payroll)?", "yesno", { required: true }),
        q("vat", "Is it likely to need VAT registration?", "yesno"),
        q("parent", "Is it part of a group (owned by another company)?", "yesno"),
      ] },
      { title: "Director", fields: [q("dirname", "Director's full name", "text", { required: true }), q("dirhome", "Director's home address", "longtext")] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["Company UTR letter", "Incorporation certificate", "Date of first trading"],
    results: [{ id: "ctutr", label: "Company UTR", clientField: "CTUTR" }, { id: "periodstart", label: "First accounting period starts", type: "date" }],
    after: ["Add the Corporation Tax and accounts services", "Ask for the Corporation Tax agent authorisation", "Diary the first CT600 and payment dates"],
  },
  {
    key: "incorporation", name: "Set up a limited company", short: "Incorporation", body: "Companies House", who: ALL_KINDS,
    summary: "Form a new private limited company (IN01): name, registered office, directors, people with significant control, shareholders and articles. Directors and PSCs need their identity verified with Companies House.",
    when: "Whenever the client is ready. Usually done in 24 hours online; check the name is available first.",
    source: "https://www.gov.uk/limited-company-formation", how: "Online through Companies House (or an authorised formation agent). Each director and PSC verifies their identity and gets a personal code.",
    sections: [
      { title: "The company", fields: [
        q("newname", "Proposed company name (and a second choice)", "text", { required: true }),
        q("newoffice", "Registered office address (in the UK; England & Wales, Scotland or Northern Ireland)", "longtext", { required: true }),
        q("email", "Registered email address (not shown publicly)", "text", { required: true }),
        q("activity", "What the company will do", "longtext", { required: true, prefill: "BusinessActivity" }), q("sic", "SIC code(s)", "text"),
        q("articles", "Articles of association", "choice", { practice: true, options: ["Model articles", "Bespoke articles"] }),
      ] },
      { title: "Directors", fields: [q("directors", "Each director: full name, date of birth, nationality, occupation, country of residence, service address and home address", "longtext", { required: true }), q("idv", "Has each director verified their identity with Companies House (personal code)?", "yesno", { required: true })] },
      { title: "People with significant control", fields: [q("pscs", "Each person with more than 25% of shares or votes, or other control: details and nature of control", "longtext", { required: true }), q("pscidv", "Have the PSCs verified their identity?", "yesno")] },
      { title: "Shares", fields: [q("shares", "Shareholders, number of shares each, class and amount paid (for example 100 ordinary £1 shares)", "longtext", { required: true }), q("capital", "Total share capital", "text")] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["Identity verification personal codes for each director and PSC", "Proof of the registered office address", "Shareholder details", "Bespoke articles, if used"],
    results: [{ id: "crn", label: "Company registration number", clientField: "CompanyNumber" }, { id: "incdate", label: "Date of incorporation", type: "date", clientField: "Incorporated" }, { id: "authcode", label: "Companies House authentication code", clientField: "CHAuthCode" }],
    after: ["Create or update the client as a limited company", "Watch for the company UTR letter and register for Corporation Tax within 3 months of trading", "Open a business bank account", "Consider PAYE, VAT and the ICO fee", "Set up the confirmation statement and accounts deadlines"],
  },
  {
    key: "mtd-itsa", name: "Making Tax Digital for Income Tax", short: "MTD for Income Tax", body: "HMRC", who: ["Individual"],
    summary: "Sign a sole trader or landlord up for Making Tax Digital for Income Tax: digital records and quarterly updates from compatible software.",
    when: "Required from 6 April 2026 if qualifying income (self-employment plus property, before expenses) was over £50,000 in 2024-25; from April 2027 if over £30,000; from April 2028 if over £20,000. Sign up before the first quarter starts.",
    source: "https://www.gov.uk/guidance/sign-up-your-business-for-making-tax-digital-for-income-tax", how: "Online by the practice through the agent services account (needs the MTD for Income Tax agent authorisation) or by the client.",
    sections: [
      { title: "About them", fields: [q("pname", "Full name", "text", { required: true, prefill: "Title" }), q("pnino", "National Insurance number", "text", { required: true, prefill: "NINumber", save: true }), q("utr", "Self Assessment UTR", "text", { required: true, prefill: "UTR", save: true })] },
      { title: "Qualifying income", fields: [
        q("selfemp", "Self-employment income (turnover) in the year tested (£)", "number"), q("property", "Property income (rents) in the year tested (£)", "number"), q("testyear", "Year tested (for example 2024-25)", "text", { required: true }),
        q("sources", "Each business and property source with its start date", "longtext", { required: true }),
        q("basis", "Cash or traditional (accruals) accounting", "choice", { options: ["Cash basis", "Traditional accounting"] }),
      ] },
      { title: "Software", fields: [q("software", "Compatible software to be used", "text", { required: true, practice: true }), q("who", "Who will send the quarterly updates?", "choice", { practice: true, options: ["The practice", "The client", "Shared"] })] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["Latest tax return (to show qualifying income)", "Business and property start dates", "Software chosen and connected"],
    results: [{ id: "from", label: "Signed up from", type: "date" }],
    after: ["Add a quarterly updates service (7 August, 7 November, 7 February, 7 May)", "Connect the software to HMRC", "Diary the final declaration (31 January)"],
  },
  {
    key: "pension", name: "Workplace pension duties", short: "Workplace pension", body: "The Pensions Regulator", who: ALL_KINDS,
    summary: "Set up automatic enrolment for a new employer: choose a scheme, enrol eligible staff, and send the declaration of compliance.",
    when: "Duties start the day the first member of staff starts work. The declaration of compliance is due within 5 months of that date. Directors-only companies may not have duties; tell the regulator.",
    source: "https://www.thepensionsregulator.gov.uk/en/employers/new-employers", how: "Online with The Pensions Regulator, using the employer PAYE reference and the letter code it sends.",
    sections: [
      { title: "The employer", fields: [q("ename", "Employer name", "text", { required: true, prefill: "Title" }), q("payeref", "Employer PAYE reference", "text", { required: true, prefill: "PAYERef" }), q("lettercode", "Letter code from The Pensions Regulator", "text"), q("contact", "Main contact name, email and phone", "longtext", { required: true })] },
      { title: "Staff", fields: [
        q("duties", "Date the first employee started (duties start date)", "date", { required: true }),
        q("staff", "Number of staff", "number", { required: true }),
        q("dironly", "Directors only, with no employment contracts (may have no duties)?", "yesno"),
        q("eligible", "Number of staff put into the scheme", "number"), q("optout", "Number already in a qualifying scheme or opted out", "number"),
      ] },
      { title: "Scheme", fields: [q("scheme", "Pension scheme and provider (for example NEST)", "text", { required: true, practice: true }), q("schemeref", "Employer reference with the provider", "text"), q("postpone", "Using postponement (up to 3 months)?", "yesno", { practice: true })] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["PAYE reference and the regulator's letter code", "Pension provider account details", "Staff list with start dates, ages and pay"],
    results: [{ id: "declared", label: "Declaration of compliance sent on", type: "date" }, { id: "redeclare", label: "Re-declaration due (about 3 years later)", type: "date" }],
    after: ["Add pension contributions to the payroll", "Diary re-enrolment and re-declaration (every 3 years)"],
  },
  {
    key: "trs", name: "Trust Registration Service", short: "Trust registration", body: "HMRC", who: ["Trust"],
    summary: "Register a trust with HMRC's Trust Registration Service: most UK express trusts must register, taxable or not.",
    when: "Within 90 days of the trust being created or becoming liable to tax. Changes must be updated within 90 days, and taxable trusts confirm the record each year.",
    source: "https://www.gov.uk/guidance/register-a-trust-as-a-trustee", how: "Online by the lead trustee or an agent with an agent services account.",
    sections: [
      { title: "The trust", fields: [q("tname", "Name of the trust", "text", { required: true, prefill: "Title" }), q("created", "Date the trust was created", "date", { required: true }), q("type", "Type of trust", "choice", { required: true, options: ["Discretionary", "Interest in possession", "Bare trust", "Will trust", "Other"] }), q("taxable", "Is it liable to UK tax (income tax, CGT, IHT, SDLT)?", "yesno", { required: true }), q("assets", "What the trust holds and its value", "longtext", { required: true })] },
      { title: "People", fields: [
        q("settlor", "Settlor(s): name, date of birth, nationality, address", "longtext", { required: true }),
        q("lead", "Lead trustee: name, date of birth, NI number or passport, address, phone and email", "longtext", { required: true }),
        q("trustees", "Other trustees: same details", "longtext"),
        q("benefs", "Beneficiaries (named or as a class)", "longtext", { required: true }),
        q("protector", "Protector or other people with control, if any", "longtext"),
      ] },
      { title: "Confirm", fields: [agent, declare] },
    ],
    docs: ["The trust deed or will", "ID details for each settlor, trustee and beneficiary", "Valuation of the trust assets at creation"],
    results: [{ id: "urn", label: "Trust UTR or URN", clientField: "UTR" }],
    after: ["Diary the 90-day update rule for any changes", "Taxable trusts: diary the annual update by 31 January"],
  },
  {
    key: "ico", name: "ICO data protection fee", short: "ICO fee", body: "ICO", who: ALL_KINDS,
    summary: "Register with the Information Commissioner's Office and pay the data protection fee. Most businesses handling personal data electronically need to, unless exempt.",
    when: "When the business starts processing personal data. Renew each year.",
    source: "https://ico.org.uk/for-organisations/data-protection-fee/", how: "Online with the ICO. The tier depends on staff numbers and turnover.",
    sections: [
      { title: "The organisation", fields: [q("oname", "Organisation name", "text", { required: true, prefill: "Title" }), q("crn", "Company number (if any)", "text", { prefill: "CompanyNumber" }), q("addr", "Address", "longtext", { required: true, prefill: "TradingAddress" }), q("contact", "Contact name, email and phone", "longtext", { required: true })] },
      { title: "Size", fields: [
        q("staff", "Number of staff", "number", { required: true }), q("turnover", "Annual turnover (£)", "number", { required: true }),
        q("tier", "Fee tier", "choice", { practice: true, options: ["Tier 1: micro (up to 10 staff or £632,000 turnover)", "Tier 2: small and medium (up to 250 staff or £36 million)", "Tier 3: large"] }),
        q("cctv", "Do they use CCTV?", "yesno"), q("dpo", "Do they have a data protection officer? Name", "text"),
      ] },
      { title: "Confirm", fields: [q("dd", "Pay by direct debit (small discount)?", "yesno"), agent, declare] },
    ],
    docs: ["Staff numbers and turnover", "Payment details"],
    results: [{ id: "icoreg", label: "ICO registration number" }, { id: "renew", label: "Renewal date", type: "date" }],
    after: ["Diary the yearly renewal", "Suggest a privacy notice and data protection policy"],
  },
];
export const regType = (key: string) => REG_TYPES.find((t) => t.key === key);
export const typesFor = (kind: string) => REG_TYPES.filter((t) => t.who.includes(kind as Kind));

// ------------------------------------------------------------------ one registration

export type RegStatus = "gathering" | "ready" | "submitted" | "done" | "cancelled";
export const STATUS_STEPS: { key: RegStatus; label: string }[] = [{ key: "gathering", label: "Gathering details" }, { key: "ready", label: "Ready to submit" }, { key: "submitted", label: "Submitted" }, { key: "done", label: "Registered" }];
export const STATUS_LABEL: Record<RegStatus, string> = { gathering: "Gathering details", ready: "Ready to submit", submitted: "Submitted, waiting", done: "Registered", cancelled: "Cancelled" };
export const STATUS_CHIP: Record<RegStatus, string> = { gathering: "amber", ready: "blue", submitted: "blue", done: "green", cancelled: "" };

export type Registration = {
  key: string; clientKey: string; type: string; status: RegStatus; answers: Record<string, string>; docs: string[]; results: Record<string, string>;
  notes: string; due: string; submittedOn: string; submittedBy: string; submissionRef: string; requestKey: string; created: string; createdBy: string; updated: string;
};
const s = (v: unknown) => String(v ?? "");
const obj = (v: unknown): Record<string, string> => { try { const o = JSON.parse(s(v) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).map(([k, x]) => [k, s(x)])) : {}; } catch { return {}; } };
const arr = (v: unknown): string[] => { try { const a = JSON.parse(s(v) || "[]"); return Array.isArray(a) ? a.map(s) : []; } catch { return []; } };
const STATUSES: RegStatus[] = ["gathering", "ready", "submitted", "done", "cancelled"];

export function readRegistration(r: Row): Registration {
  const st = s(r.Status) as RegStatus;
  return {
    key: s(r.Key), clientKey: s(r.ClientKey), type: s(r.Type), status: STATUSES.includes(st) ? st : "gathering", answers: obj(r.Answers), docs: arr(r.Docs), results: obj(r.Results),
    notes: s(r.Notes), due: s(r.DueDate).slice(0, 10), submittedOn: s(r.SubmittedOn).slice(0, 10), submittedBy: s(r.SubmittedBy), submissionRef: s(r.SubmissionRef), requestKey: s(r.RequestKey),
    created: s(r.Created), createdBy: s(r.CreatedBy), updated: s(r.Updated),
  };
}

/** The fields that apply to this client and these answers. */
export function shownFields(t: RegType, kind: string, answers: Record<string, string>): { section: string; field: RegField }[] {
  const out: { section: string; field: RegField }[] = [];
  for (const sec of t.sections) for (const f of sec.fields) {
    if (f.who && !f.who.includes(kind as Kind)) continue;
    if (f.when && !f.when.is.includes(s(answers[f.when.id]))) continue;
    out.push({ section: sec.title, field: f });
  }
  return out;
}

/** Answers a new registration starts with: whatever the client record already holds. */
export function startAnswers(t: RegType, client: Row): Record<string, string> {
  const a: Record<string, string> = {};
  for (const sec of t.sections) for (const f of sec.fields) {
    if (!f.prefill || a[f.id]) continue;
    const v = s(client[f.prefill]).trim();
    if (v && (!f.who || f.who.includes(s(client.Kind) as Kind))) a[f.id] = f.type === "date" ? v.slice(0, 10) : v;
  }
  return a;
}

const answered = (f: RegField, v: string) => (f.type === "tick" ? v === "yes" : !!v.trim());
export function missingFields(t: RegType, kind: string, answers: Record<string, string>): RegField[] {
  return shownFields(t, kind, answers).map((x) => x.field).filter((f) => f.required && !answered(f, s(answers[f.id])));
}
export function progress(t: RegType, kind: string, answers: Record<string, string>): { done: number; total: number; pct: number } {
  const req = shownFields(t, kind, answers).map((x) => x.field).filter((f) => f.required);
  const done = req.filter((f) => answered(f, s(answers[f.id]))).length;
  return { done, total: req.length, pct: req.length ? Math.round((done / req.length) * 100) : 100 };
}

/** The questions to put to the client as a form: what's still missing that they can answer (and, optionally, the rest they could check). */
export function clientQuestions(t: RegType, kind: string, answers: Record<string, string>, all = false): FormField[] {
  return shownFields(t, kind, answers).map((x) => x.field)
    .filter((f) => !f.practice && !f.when && (all || (f.required && !answered(f, s(answers[f.id])))))
    .map((f) => ({ id: f.id, label: f.label, type: f.type, required: !!f.required, ...(f.options ? { options: f.options } : {}), ...(f.help ? { help: f.help } : {}), ...(f.prefill ? { prefill: f.prefill } : {}) }));
}

/** Answers from a completed client form that fill gaps (or change answers) on the registration. */
export function answersFromForm(current: Record<string, string>, formAnswers: Record<string, string>): { id: string; from: string; to: string }[] {
  return Object.entries(formAnswers).map(([id, v]) => ({ id, from: s(current[id]), to: s(v).trim() })).filter((x) => x.to && x.to !== x.from);
}

// ------------------------------------------------------------------ dates and tests

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
const parse = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(`${v.slice(0, 10)}T00:00:00Z`) : undefined);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
const addMonths = (d: Date, n: number) => { const x = new Date(d); const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(day, last)); return x; };
const monthEnd = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
/** 5 October after the end of the tax year a date falls in. */
export const saDeadline = (d: Date) => { const y = d.getUTCMonth() > 3 || (d.getUTCMonth() === 3 && d.getUTCDate() >= 6) ? d.getUTCFullYear() + 1 : d.getUTCFullYear(); return `${y}-10-05`; };

export type Deadline = { date: string; label: string; also?: { date: string; label: string } };
/** The date the registration must be made by, worked out from the answers, where the rules give one. */
export function deadline(typeKey: string, a: Record<string, string>): Deadline | undefined {
  const d = (id: string) => parse(s(a[id]));
  switch (typeKey) {
    case "vat": {
      if (a.reason === "Over the threshold in the last 12 months" && d("exceeded")) {
        const m = d("exceeded")!;
        return { date: iso(addDays(monthEnd(m), 30)), label: "Register by (30 days after the end of the month it went over)", also: { date: iso(new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 2, 1))), label: "Registered from" } };
      }
      if (a.reason === "Expect to go over in the next 30 days" && d("expected")) return { date: iso(addDays(d("expected")!, 30)), label: "Register by (end of the 30 days)", also: { date: s(a.expected).slice(0, 10), label: "Registered from" } };
      return undefined;
    }
    case "paye": return d("firstpay") ? { date: s(a.firstpay).slice(0, 10), label: "Register before the first payday", also: { date: iso(addMonths(d("firstpay")!, -2)), label: "Not before" } } : undefined;
    case "cis-con": return d("firstsub") ? { date: s(a.firstsub).slice(0, 10), label: "Register before paying the first subcontractor" } : undefined;
    case "cis-sub": return d("started") ? { date: s(a.started).slice(0, 10), label: "Register before starting work for a contractor" } : undefined;
    case "sa-self": case "partnership": return d("started") ? { date: saDeadline(d("started")!), label: "Register by (5 October after the tax year they started)" } : undefined;
    case "ct": return d("started") ? { date: iso(addMonths(d("started")!, 3)), label: "Tell HMRC within 3 months of starting activity" } : undefined;
    case "trs": return d("created") ? { date: iso(addDays(d("created")!, 90)), label: "Register within 90 days of creation" } : undefined;
    case "pension": return d("duties") ? { date: iso(addMonths(d("duties")!, 5)), label: "Declaration of compliance due (5 months after duties start)" } : undefined;
    default: return undefined;
  }
}

export type Check = { ok: boolean | null; text: string };
const num = (v: unknown) => { const n = Number(s(v).replace(/[£,\s]/g, "")); return s(v).trim() && Number.isFinite(n) ? n : undefined; };
const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;

/** Tests the answers against the rules: VAT threshold, CIS gross payment tests, MTD for Income Tax start, PAYE timing. */
export function checks(typeKey: string, kind: string, a: Record<string, string>, client: Row, today: string): Check[] {
  const out: Check[] = [];
  const t = regType(typeKey);
  for (const n of t?.needs || []) if (!n.unless(client)) out.push({ ok: false, text: n.why });
  if (typeKey === "vat") {
    const past = num(a.past12), next = num(a.next12);
    if (past !== undefined) out.push(past > VAT_THRESHOLD ? { ok: true, text: `Last 12 months ${gbp(past)} is over the ${gbp(VAT_THRESHOLD)} threshold: registration is compulsory.` } : { ok: null, text: `Last 12 months ${gbp(past)} is under the ${gbp(VAT_THRESHOLD)} threshold${a.reason === "Voluntary" ? "; a voluntary registration is fine." : ". Check the reason: this would be voluntary."}` });
    if (next !== undefined && next <= 150000 && a.scheme === "Flat Rate Scheme") out.push({ ok: true, text: "Expected turnover is within the Flat Rate Scheme limit (£150,000)." });
    if (next !== undefined && next > 150000 && (a.scheme === "Flat Rate Scheme" || a.scheme === "Annual accounting")) out.push({ ok: false, text: `${a.scheme} is only for expected taxable turnover up to £150,000.` });
    if (a.zero === "Yes") out.push({ ok: null, text: "Mostly zero-rated sales: they could ask HMRC for an exception from registering (but then can't reclaim VAT)." });
  }
  if (typeKey === "cis-sub" && a.gross === "Yes") {
    const turn = num(a.turnover), people = Math.max(1, num(a.people) || 1);
    if (turn !== undefined) {
      if (kind === "Individual") out.push(turn >= CIS_GPS.perPerson ? { ok: true, text: `Turnover test met: ${gbp(turn)} is at least ${gbp(CIS_GPS.perPerson)}.` } : { ok: false, text: `Turnover test not met: a sole trader needs ${gbp(CIS_GPS.perPerson)} of net construction turnover (has ${gbp(turn)}).` });
      else {
        const need = Math.min(CIS_GPS.perPerson * people, CIS_GPS.whole);
        out.push(turn >= need ? { ok: true, text: `Turnover test met: ${gbp(turn)} against ${gbp(need)} (${gbp(CIS_GPS.perPerson)} for each of ${people}, or ${gbp(CIS_GPS.whole)} for the whole business).` } : { ok: false, text: `Turnover test not met: needs ${gbp(need)} (${gbp(CIS_GPS.perPerson)} for each of ${people}, or ${gbp(CIS_GPS.whole)} for the whole business); has ${gbp(turn)}.` });
      }
    }
    if (a.bankacc === "No") out.push({ ok: false, text: "Business test: they need a UK bank account for the business." });
    if (a.ontime === "No") out.push({ ok: false, text: "Compliance test: late returns or payments in the last 12 months can mean gross payment status is refused." });
  }
  if (typeKey === "mtd-itsa" || typeKey === "sa-self") {
    const inc = (num(a.selfemp) || 0) + (num(a.property) || 0) || num(a.mtd);
    if (inc) {
      const step = MTD_ITSA_STEPS.find((x) => inc > x.over);
      out.push(step ? { ok: true, text: `Qualifying income ${gbp(inc)} is over ${gbp(step.over)}: Making Tax Digital for Income Tax from ${step.from.slice(8)}/${step.from.slice(5, 7)}/${step.from.slice(0, 4)}.` } : { ok: null, text: `Qualifying income ${gbp(inc)} is not over £20,000: Making Tax Digital for Income Tax isn't required yet (they can join voluntarily).` });
    }
  }
  if (typeKey === "paye" && parse(s(a.firstpay))) {
    const earliest = iso(addMonths(parse(s(a.firstpay))!, -2));
    if (today < earliest) out.push({ ok: null, text: `Too early to register: HMRC accepts it no more than 2 months before the first payday (from ${earliest}).` });
    else if (today > s(a.firstpay).slice(0, 10)) out.push({ ok: false, text: "The first payday has passed: register now and report any late payments." });
    if (a.cis === "Yes") out.push({ ok: null, text: "Paying subcontractors too: answer yes to CIS in the PAYE registration, or start a CIS contractor registration." });
  }
  if (typeKey === "ct" && !s(a.ctutr).trim()) out.push({ ok: false, text: "The company's UTR is needed first. It is posted to the registered office after incorporation." });
  if (typeKey === "incorporation" && a.idv === "No") out.push({ ok: false, text: "Every director must verify their identity with Companies House before the company can be formed." });
  if (typeKey === "pension" && a.dironly === "Yes") out.push({ ok: null, text: "Directors only with no employment contracts: there may be no duties. Tell The Pensions Regulator rather than enrol." });
  return out;
}

/** Plain text of the answers, section by section, to paste into the online service or keep on file. */
export function asText(t: RegType, kind: string, client: Row, r: Pick<Registration, "answers">): string {
  const lines = [`${t.name}: ${s(client.Title)}`, ""];
  let sec = "";
  for (const { section, field } of shownFields(t, kind, r.answers)) {
    if (section !== sec) { if (sec) lines.push(""); lines.push(section.toUpperCase()); sec = section; }
    const v = s(r.answers[field.id]).trim();
    lines.push(`${field.label}: ${field.type === "tick" ? (v === "yes" ? "Confirmed" : "Not confirmed") : v || "—"}`);
  }
  return lines.join("\n");
}

/** What marking it registered would change on the client: the references that came back, and answers marked to save, where they differ. */
export function clientUpdates(t: RegType, kind: string, r: Pick<Registration, "answers" | "results">, client: Row): { field: string; label: string; from: string; to: string }[] {
  const out: { field: string; label: string; from: string; to: string }[] = [];
  const add = (field: string, label: string, to: string) => {
    to = to.trim();
    if (!to || out.some((x) => x.field === field)) return;
    const from = s(client[field]).trim();
    if (from !== to) out.push({ field, label, from, to });
  };
  for (const res of t.results) if (res.clientField) add(res.clientField, res.label, s(r.results[res.id]));
  if (t.key === "cis-con") add("CISStatus", "CIS contractor", "registered");
  for (const { field } of shownFields(t, kind, r.answers)) if (field.save && field.prefill) add(field.prefill, field.label, s(r.answers[field.id]));
  return out;
}
