import { getI18n } from 'react-i18next';
import { PLUGIN } from '~/orpc.ts';

/** The config's words, which core shows in the member's language: the English is the key. */
export const addConfigWords = () => {
  // Core titles the app from the module name `tms`, as "Tms".
  getI18n()?.addResourceBundle('en', PLUGIN, { Tms: 'TMS' }, true, false);
  getI18n()?.addResourceBundle(
    'mn',
    PLUGIN,
    {
      Tms: 'TMS',
      'Add-ons': 'Нэмэлт үйлчилгээ',
      Assignments: 'Томилгоо',
      Booking: 'Захиалга',
      Bookings: 'Захиалга',
      Channel: 'Суваг',
      Connection: 'Холболт',
      Costs: 'Зардал',
      Departure: 'Хуваарь',
      Departures: 'Хуваарь',
      Enquiry: 'Хүсэлт',
      Enquiries: 'Хүсэлт',
      Quotations: 'Үнийн санал',
      Payment: 'Төлбөр',
      'Seat hold': 'Суудлын түр барилт',
      Quotation: 'Үнийн санал',
      'Promo code': 'Промо код',
      'Departures in the next two weeks, with their seats and readiness.':
        'Ойрын хоёр долоо хоногийн хуваарь, суудал ба бэлэн байдлын хамт.',
      Itinerary: 'Маршрут',
      Listings: 'Борлуулах аялал',
      Manifest: 'Аялагчдын жагсаалт',
      'Next departures': 'Дараагийн хуваарь',
      Passengers: 'Аялагчид',
      Payments: 'Төлбөр',
      Prices: 'Үнэ',
      Readiness: 'Бэлэн байдал',
      Resource: 'Нөөц',
      Rooming: 'Өрөө хуваарилалт',
      Service: 'Үйлчилгээ',
      Services: 'Үйлчилгээ',
      Settings: 'Тохиргоо',
      Supplier: 'Нийлүүлэгч',
      Team: 'Баг',
      Tour: 'Аялал',
      Translations: 'Орчуулга',
      'Travel details': 'Аяллын мэдээлэл',
      Waitlist: 'Хүлээлгийн жагсаалт',
    },
    true,
    false,
  );
};
