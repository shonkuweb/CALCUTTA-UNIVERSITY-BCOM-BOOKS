import PDFDocument from 'pdfkit';

const guides = [
  {
    semester: 1, title: 'Financial Accounting', subject: 'Accounting', color: 'green', icon: 'ledger',
    chapters: [
      ['The accounting equation', 'Assets are resources controlled by a business. Liabilities are obligations to other parties. Equity is the residual interest after subtracting liabilities from assets. Every transaction keeps Assets = Liabilities + Equity in balance.', 'An owner contributes ₹40,000 in cash. Cash and equity each increase by ₹40,000. The business then borrows ₹10,000. Cash becomes ₹50,000, liabilities become ₹10,000, and equity stays ₹40,000.', 'The business purchases equipment for ₹8,000 in cash. What happens to total assets?', 'Total assets stay at ₹50,000. Cash falls by ₹8,000 and equipment increases by the same amount.'],
      ['Journal entries and trial balance', 'Record each transaction in the journal with equal debits and credits. Asset and expense increases normally go on the debit side. Liability, equity and revenue increases normally go on the credit side. Post entries to ledger accounts before preparing the trial balance.', 'A business pays ₹2,000 for rent. Debit Rent Expense and credit Cash by ₹2,000 each. An agreed trial balance checks arithmetic equality, even though a forgotten transaction can still go undetected.', 'How would you record a ₹6,000 credit sale, ignoring inventory entries?', 'Debit Accounts Receivable and credit Sales Revenue by ₹6,000 each.'],
    ],
  },
  {
    semester: 2, title: 'Business Economics', subject: 'Economics', color: 'rust', icon: 'chart',
    chapters: [
      ['Demand and elasticity', 'Demand describes how much buyers are willing and able to purchase at a range of prices. A price change moves along the demand curve. Changes in income, preferences or related prices can shift the entire curve.', 'If a 10% price rise results in a 15% fall in quantity demanded, the approximate own-price elasticity is -1.5. Its absolute value exceeds one, so demand is elastic over that movement.', 'A price fall of 5% increases quantity demanded by 2%. Is demand elastic?', 'Its approximate elasticity is -0.4, so demand is inelastic over that movement.'],
      ['Costs and break-even output', 'Fixed costs remain constant over a relevant output range. Variable costs change with output. Contribution per unit is selling price minus variable cost per unit. Break-even units equal fixed costs divided by contribution per unit when price and unit costs are constant.', 'With fixed costs of ₹15,000 and a contribution of ₹50 per unit, the business breaks even at 300 units.', 'If contribution rises to ₹75 with fixed costs unchanged, find the new break-even output.', 'The new break-even output is 200 units.'],
    ],
  },
  {
    semester: 3, title: 'Business Law', subject: 'Law', color: 'blue', icon: 'scales',
    chapters: [
      ['Offer and acceptance', 'A contract starts with an agreement. For an introduction to Indian contract law, distinguish a proposal that can be accepted from an invitation to make an offer. Acceptance generally needs to be absolute and unqualified. Use the current Indian Contract Act and your course materials for statutory wording and exceptions.', 'A buyer offers ₹20,000 for equipment. The seller replies that they will accept ₹22,000. That reply proposes different terms and can operate as a counteroffer.', 'Why does a reply changing the price matter?', 'It changes a material term and is generally a counteroffer instead of an unqualified acceptance.'],
      ['Consideration and capacity', 'Consideration concerns what is given, done or promised in connection with a promise. Capacity concerns whether a person is legally competent to contract. Each is a separate issue when deciding enforceability.', 'A seller promises to deliver a desk and a buyer promises to pay the agreed price. The reciprocal promises illustrate consideration.', 'Does identifying consideration settle every question of enforceability?', 'No. Check capacity, free consent, lawful object and other applicable rules and exceptions.'],
    ],
  },
  {
    semester: 4, title: 'Cost Accounting', subject: 'Accounting', color: 'gold', icon: 'ledger',
    chapters: [
      ['Classifying production costs', 'Direct costs are traceable to a cost object economically. Indirect costs are allocated. Prime cost combines direct materials, direct labour and direct expenses. Manufacturing overhead includes indirect production costs.', 'Direct materials of ₹12,000, direct labour of ₹8,000 and direct expenses of ₹1,000 give a prime cost of ₹21,000.', 'Is factory supervision typically direct labour for a single product unit?', 'It is typically manufacturing overhead because supervision is shared across production.'],
      ['Overhead absorption', 'A predetermined absorption rate divides estimated overhead by estimated activity. Use an activity base that reflects how overhead is incurred, such as machine hours in an automated department.', 'Budgeted overhead of ₹90,000 over 3,000 machine hours gives ₹30 per machine hour.', 'How much overhead is absorbed by a job using 40 machine hours?', 'It absorbs ₹1,200 at the predetermined rate.'],
    ],
  },
  {
    semester: 5, title: 'Financial Management', subject: 'Finance', color: 'green', icon: 'chart',
    chapters: [
      ['Time value of money', 'An amount available today can earn a return. Discounting converts a future cash flow into a present value. For annual compounding, divide the future amount by (1 + rate) raised to the number of years.', 'A ₹12,100 payment due in two years has a present value of ₹10,000 at a 10% annual discount rate.', 'What is the present value of ₹11,000 due in one year at 10%?', 'The present value is ₹10,000.'],
      ['Net present value', 'NPV equals the present value of expected cash inflows minus the present value of outflows. A positive NPV indicates that expected cash flows exceed the required return under the assumptions used.', 'An initial investment of ₹10,000 that returns ₹11,550 after one year has an NPV of ₹500 at a 10% discount rate.', 'With the same investment and rate, what inflow earns an NPV of zero?', 'An inflow of ₹11,000 after one year.'],
    ],
  },
  {
    semester: 6, title: 'Auditing Principles', subject: 'Auditing', color: 'rust', icon: 'scales',
    chapters: [
      ['Audit evidence', 'Audit evidence supports the conclusions underlying an audit opinion. Sufficiency concerns quantity. Appropriateness concerns quality, including relevance and reliability. The evidence needed depends on risk and the assertion being tested.', 'A bank confirmation obtained directly from the bank can support a cash balance. A reconciliation tests how that balance relates to the books.', 'Can gathering more copies of an unreliable document resolve a quality problem?', 'Additional copies do not improve the source. Seek independent or otherwise stronger evidence.'],
      ['Internal controls', 'Controls help prevent or detect errors and fraud. Segregation of duties separates authorization, custody and recording where practical. An auditor evaluates relevant controls as part of understanding and responding to risk.', 'An employee who prepares supplier payments should not be the only person authorized to release them. An independent review can help identify unauthorized payments.', 'What control could reduce the risk of duplicate supplier payments?', 'Match invoices to purchase records and flag duplicate supplier invoice numbers before payment.'],
    ],
  },
];

export const starterBooks = guides.map(({ chapters, ...book }) => ({
  ...book,
  id: `guide-${book.semester}`,
  author: 'CU Library Study Guides',
  description: 'An original introductory study guide with worked examples and practice questions. Check your current CU syllabus for required readings.',
  chapters: chapters.map(([title], index) => ({ title, id: `guide-${book.semester}-${index + 1}` })),
}));

export function starterChapter(id) {
  const [book] = starterBooks.filter(item => item.chapters.some(chapter => chapter.id === id));
  if (!book) return null;

  const index = book.chapters.findIndex(chapter => chapter.id === id);
  const [title, overview, example, exercise, answer] = guides[book.semester - 1].chapters[index];

  return {
    title,
    writeTo(response) {
      const document = new PDFDocument({ size: 'A4', margin: 65, info: { Title: title, Author: book.author } });
      document.pipe(response);
      const text = value => value.replaceAll('₹', 'INR ');
      document.font('Helvetica').fontSize(11).fillColor('#356455').text(`CU LIBRARY STUDY GUIDES   /   SEMESTER ${book.semester}`);
      document.moveDown(1.5).font('Times-Roman').fontSize(33).fillColor('#172821').text(title);
      document.moveDown(0.5).font('Helvetica').fontSize(12).text(book.title);
      for (const [heading, body] of [['Overview', overview], ['Worked example', example], ['Practice', exercise], ['Answer', answer]]) {
        document.moveDown(1.4).font('Helvetica-Bold').fontSize(13).text(heading);
        document.moveDown(0.4).font('Helvetica').fontSize(11).text(text(body), { lineGap: 4 });
      }
      document.end();
    },
  };
}
