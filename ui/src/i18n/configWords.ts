import { getI18n } from 'react-i18next';
import { PLUGIN } from '~/orpc.ts';

/** The config's words, which core shows in the member's language: the English is the key. */
export const addConfigWords = () =>
  getI18n()?.addResourceBundle(
    'mn',
    PLUGIN,
    {
      Tms: 'Аялал жуулчлал',
      'Add-ons': 'Нэмэлт үйлчилгээ',
      Assignments: 'Томилгоо',
      Booking: 'Захиалга',
      Bookings: 'Захиалга',
      Channel: 'Суваг',
      Connection: 'Холболт',
      Costs: 'Зардал',
      Departure: 'Хуваарь',
      Departures: 'Хуваарь',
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
      Services: 'Үйлчилгээ',
      Settings: 'Тохиргоо',
      Supplier: 'Нийлүүлэгч',
      Team: 'Баг',
      Tour: 'Аялал',
      'Travel details': 'Аяллын мэдээлэл',
      Waitlist: 'Хүлээлгийн жагсаалт',
    },
    true,
    false,
  );
