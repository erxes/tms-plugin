/**
 * Activity summaries TMS writes from a fixed sentence, in English with `{{slots}}`, and the same
 * sentence in Mongolian. Core reads a summary back against the plugin's translated sentences and
 * shows it in the member's language with the slots' values, so a summary written with `say`
 * always reads in both. The values are data (names, numbers, dates), never English words.
 */
const SENTENCES = {
  enquiryReceived: ['Enquiry {{enquiry}} received', 'Хүсэлт {{enquiry}} ирсэн'],
  enquiryChanged: ['Enquiry {{enquiry}} changed', 'Хүсэлт {{enquiry}} өөрчлөгдсөн'],
  enquiryNew: ['Enquiry {{enquiry}} is new again', 'Хүсэлт {{enquiry}} дахин шинэ болсон'],
  enquiryInProgress: ['Enquiry {{enquiry}} in progress', 'Хүсэлт {{enquiry}} хийгдэж байна'],
  enquiryQuoted: ['Enquiry {{enquiry}} quoted', 'Хүсэлт {{enquiry}}-д үнийн санал илгээсэн'],
  enquiryAccepted: ['Enquiry {{enquiry}} accepted', 'Хүсэлт {{enquiry}} зөвшөөрөгдсөн'],
  enquiryBooked: ['Enquiry {{enquiry}} booked', 'Хүсэлт {{enquiry}} захиалга болсон'],
  enquiryLost: ['Enquiry {{enquiry}} lost: {{reason}}', 'Хүсэлт {{enquiry}} алдсан: {{reason}}'],
  quotationIssued: ['Issued quotation {{quotation}}', 'Үнийн санал {{quotation}} илгээсэн'],
  quotationAccepted: [
    'Quotation {{quotation}} accepted',
    'Үнийн санал {{quotation}} зөвшөөрөгдсөн',
  ],
  quotationDeclined: [
    'Quotation {{quotation}} declined: {{reason}}',
    'Үнийн санал {{quotation}}-аас татгалзсан: {{reason}}',
  ],
  quotationRevised: ['Quotation {{quotation}} revised', 'Үнийн санал {{quotation}} шинэчлэгдсэн'],
  quotationNotSelected: [
    'Quotation {{quotation}} not selected',
    'Үнийн санал {{quotation}} сонгогдоогүй',
  ],
  quotationExpired: [
    'Quotation {{quotation}} expired',
    'Үнийн санал {{quotation}}-ын хугацаа дууссан',
  ],
  quotationBooked: [
    'Booked quotation {{quotation}} as {{number}}',
    'Үнийн санал {{quotation}}-г {{number}} захиалга болгосон',
  ],
  quotationDeparturePlanned: [
    'Reviewed quotation {{quotation}} and prepared departure {{departure}}',
    'Үнийн санал {{quotation}}-г хянаж, {{departure}} хуваарийг бэлтгэлээ',
  ],
  tourCreated: ['Created tour {{tour}}', 'Аялал {{tour}} үүсгэсэн'],
  tourPublished: [
    'Published version {{version}} of {{tour}}',
    '{{tour}} аяллын {{version}}-р хувилбарыг нийтэлсэн',
  ],
  departureScheduled: ['Scheduled {{tour}} on {{date}}', '{{tour}}-г {{date}}-нд товлосон'],
  bookingCreated: [
    'Booked {{tour}} ({{date}}) for {{count}}',
    '{{tour}} ({{date}}) аяллыг {{count}} хүнд захиалсан',
  ],
  waitlistJoined: [
    'Joined the waitlist of {{departure}} for {{count}}',
    '{{departure}} хуваарийн хүлээлгийн жагсаалтад {{count}} суудлаар бүртгүүлсэн',
  ],
  waitlistOffered: [
    'Offered seats on {{departure}} from the waitlist: {{count}}',
    '{{departure}} хуваарийн хүлээлгийн жагсаалтаас {{count}} суудал санал болгосон',
  ],
  bookingConfirmed: ['Confirmed booking {{number}}', 'Захиалга {{number}} баталгаажсан'],
  bookingCancelled: [
    'Cancelled booking {{number}}: {{reason}}',
    'Захиалга {{number}} цуцлагдсан: {{reason}}',
  ],
  bookingMoved: [
    'Moved booking {{number}} to {{departure}} ({{date}})',
    'Захиалга {{number}}-г {{departure}} ({{date}}) хуваарь руу шилжүүлсэн',
  ],
  bookingReinstated: ['Reinstated booking {{number}}', 'Захиалга {{number}} сэргээгдсэн'],
  cancellationRequested: [
    'The traveller asked to cancel booking {{number}}',
    'Аялагч {{number}} захиалгыг цуцлахыг хүссэн',
  ],
  cancellationDeclined: [
    'Declined the request to cancel booking {{number}}',
    '{{number}} захиалгыг цуцлах хүсэлтийг татгалзсан',
  ],
  paymentReceived: [
    'Received {{amount}} for booking {{number}}',
    'Захиалга {{number}}: {{amount}} төлбөр хүлээн авсан',
  ],
  bookingRefunded: [
    'Refunded {{amount}} of booking {{number}}',
    'Захиалга {{number}}: {{amount}} буцаасан',
  ],
  bookingPaid: ['Booking {{number}} paid in full', 'Захиалга {{number}} бүрэн төлөгдсөн'],
  seatsHeld: [
    'Held seats on {{departure}}: {{seats}}',
    '{{departure}} хуваарьт суудал түр барьсан: {{seats}}',
  ],
  seatsReleased: ['Released held seats: {{seats}}', 'Түр барьсан суудал чөлөөлсөн: {{seats}}'],
  seatsLapsed: ['Held seats lapsed: {{seats}}', 'Түр барьсан суудлын хугацаа дууссан: {{seats}}'],
  departureStarted: ['Started {{departure}}', '{{departure}} хуваарь эхэлсэн'],
  departureCompleted: ['Completed {{departure}}', '{{departure}} хуваарь дууссан'],
  departureCancelled: [
    'Cancelled {{departure}}: {{reason}}',
    '{{departure}} хуваарь цуцлагдсан: {{reason}}',
  ],
  departureSeats: [
    'Seats on {{departure}}: {{from}} to {{to}}',
    '{{departure}} хуваарийн суудал: {{from}}-с {{to}} болсон',
  ],
  costRecorded: ['Recorded the actual cost of {{cost}}', '{{cost}}-ийн бодит зардлыг бүртгэсэн'],
  resourceUnavailabilityAdded: [
    'Recorded unavailability for {{resource}}',
    '{{resource}}-ийн завгүй хугацааг бүртгэлээ',
  ],
  resourceUnavailabilityChanged: [
    'Changed unavailability for {{resource}}',
    '{{resource}}-ийн завгүй хугацааг өөрчиллөө',
  ],
  resourceAssigned: [
    '{{resource}} assigned to {{departure}}',
    '{{resource}}-г {{departure}} хуваарьт томилсон',
  ],
  taskDone: ['Done: {{task}}', 'Дууссан: {{task}}'],
  fieldsChanged: [
    'Changed {{count}} details of {{record}}',
    '{{record}}: {{count}} мэдээлэл өөрчлөгдсөн',
  ],
  detailsChanged: ['Changed details of {{record}}', '{{record}}: мэдээлэл өөрчлөгдсөн'],
  departureMoved: [
    'Moved {{departure}} to {{date}}',
    '{{departure}} хуваарийг {{date}} руу шилжүүлсэн',
  ],
  passengerAdded: [
    'Added {{passenger}} to booking {{number}}',
    'Захиалга {{number}}: {{passenger}} аялагч нэмсэн',
  ],
  passengerRemoved: [
    'Removed {{passenger}} from booking {{number}}',
    'Захиалга {{number}}: {{passenger}} аялагчийг хассан',
  ],
  resourceAdded: ['Added resource {{resource}}', 'Нөөц {{resource}} нэмсэн'],
  supplierAdded: ['Added supplier {{supplier}}', 'Нийлүүлэгч {{supplier}} нэмсэн'],
  supplierApproved: ['Approved {{supplier}}', 'Нийлүүлэгч {{supplier}}-г баталсан'],
  supplierDeactivated: ['Deactivated {{supplier}}', 'Нийлүүлэгч {{supplier}}-г идэвхгүй болгосон'],
  supplierPending: [
    'Sent back for approval: {{supplier}}',
    'Дахин батлуулахаар буцаасан: {{supplier}}',
  ],
  channelAdded: ['Added sales channel {{channel}}', 'Борлуулалтын суваг {{channel}} нэмсэн'],
  channelOn: ['Switched on {{channel}}', 'Борлуулалтын суваг {{channel}}-г идэвхжүүлсэн'],
  channelOff: ['Switched off {{channel}}', 'Борлуулалтын суваг {{channel}}-г идэвхгүй болгосон'],
  listed: ['Listed {{listing}}', '{{listing}}-г борлуулалтад гаргасан'],
  unlisted: ['Took {{listing}} off sale', '{{listing}}-г борлуулалтаас хассан'],
} as const satisfies Record<string, readonly [string, string]>;

export type Sentence = keyof typeof SENTENCES;

/** `text` with each `{{slot}}` replaced by its value; a slot without one stays as it is. */
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replaceAll(/\{\{(\w+)\}\}/g, (slot, name: string) =>
    name in values ? String(values[name]) : slot,
  );

/** The sentence with its slots filled: the English summary core translates back. */
export const say = (sentence: Sentence, values: Record<string, string | number>) =>
  fill(SENTENCES[sentence][0], values);

/**
 * Each field a change names, in English and in Mongolian as TMS's forms label it. A change of one
 * of them reads as its own sentence; any other change reads as a count of details.
 */
export const FIELD_LABELS: Record<string, readonly [string, string]> = {
  code: ['code', 'Код'],
  name: ['name', 'Нэр'],
  category: ['category', 'Ангилал'],
  destination: ['destination', 'Чиглэл'],
  destinations: ['destinations', 'Очих газрууд'],
  imageIds: ['images', 'Зураг'],
  contentLanguage: ['content language', 'Агуулгын хэл'],
  summary: ['short description', 'Товч тайлбар'],
  highlights: ['highlights', 'Онцлох зүйлс'],
  importantInfo: ['important information', 'Анхаарах мэдээлэл'],
  terms: ['terms', 'Нөхцөл'],
  seoTitle: ['SEO title', 'SEO гарчиг'],
  seoDescription: ['SEO description', 'SEO тайлбар'],
  market: ['market', 'Жуулчны урсгал'],
  scheduling: ['way it runs', 'Явагдах хэлбэр'],
  pricingMode: ['pricing', 'Үнийн хэлбэр'],
  durationDays: ['number of days', 'Өдөр'],
  description: ['description', 'Тайлбар'],
  difficulty: ['difficulty', 'Хүндрэл'],
  minGroupSize: ['smallest group', 'Бүлгийн доод хэмжээ'],
  maxGroupSize: ['largest group', 'Бүлгийн дээд хэмжээ'],
  included: ['what is included', 'Багтсан'],
  excluded: ['what is not included', 'Багтаагүй'],
  currency: ['currency', 'Валют'],
  cancellationPolicy: ['cancellation policy', 'Цуцлалтын нөхцөл'],
  pictures: ['pictures', 'Зургууд'],
  cover: ['cover picture', 'Нүүр зураг'],
  'picture words': ['picture texts', 'Зургийн текст'],
  'picture order': ['picture order', 'Зургийн дараалал'],
  'mn translation': ['Mongolian translation', 'Монгол орчуулга'],
  'en translation': ['English translation', 'Англи орчуулга'],
  customerId: ['customer', 'Харилцагч'],
  contactName: ['contact name', 'Холбоо барих'],
  contactEmail: ['contact email', 'Имэйл'],
  contactPhone: ['contact phone', 'Утас'],
  agentName: ['agent', 'Агент'],
  depositAmount: ['deposit', 'Урьдчилгаа'],
  externalReference: ['reference', 'Лавлах дугаар'],
  notes: ['notes', 'Тэмдэглэл'],
  discount: ['discount', 'Хөнгөлөлт'],
  promoCode: ['promo code', 'Промо код'],
  type: ['type', 'Төрөл'],
  serviceArea: ['service area', 'Үйлчилгээний бүс'],
  contractReference: ['contract reference', 'Гэрээний дугаар'],
  paymentTerms: ['payment terms', 'Төлбөрийн нөхцөл'],
  rating: ['rating', 'Үнэлгээ'],
  userId: ['staff member', 'Ажилтан'],
  capacity: ['capacity', 'Багтаамж'],
  skills: ['skills', 'Ур чадвар'],
  languages: ['languages', 'Хэл'],
  license: ['license', 'Үнэмлэх'],
  costRate: ['day rate', 'Өдрийн хөлс'],
  status: ['status', 'Төлөв'],
  kind: ['kind', 'Төрөл'],
  commissionPercent: ['commission', 'Шимтгэл'],
  active: ['active', 'Идэвхтэй'],
  portalScopes: ['website API scopes', 'Вэбсайтын API эрх'],
  startDate: ['start date', 'Эхлэх огноо'],
  endDate: ['end date', 'Дуусах огноо'],
  departureTime: ['departure time', 'Хөдлөх цаг'],
  returnTime: ['return time', 'Буцах цаг'],
  minParticipants: ['fewest travellers', 'Доод тоо'],
  bookingCutoff: ['sales close', 'Борлуулалт хаагдах'],
};

const fieldSentence = (label: string) => `Changed the ${label} of {{record}}`;

/**
 * What changed on a record, in a sentence core translates: one known field by its label, else
 * how many details. The fields themselves stay in the event's `changed`.
 */
export const sayChanged = (changed: string[], record: string) => {
  const label = changed.length === 1 ? FIELD_LABELS[changed[0] ?? ''] : undefined;

  if (label) return fieldSentence(label[0]).replaceAll('{{record}}', record);

  return changed.length
    ? say('fieldsChanged', { record, count: changed.length })
    : say('detailsChanged', { record });
};

/** Each sentence in Mongolian, keyed by its English: added to the manifest's translations. */
export const SENTENCES_MN: Record<string, string> = {
  ...Object.fromEntries(Object.values(SENTENCES)),
  ...Object.fromEntries(
    Object.values(FIELD_LABELS).map(([en, mn]) => [
      fieldSentence(en),
      `{{record}}: ${mn} өөрчлөгдсөн`,
    ]),
  ),
};
