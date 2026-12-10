import { index, route, type RouteConfig } from '@react-router/dev/routes';

// Every page lives under its language: /mn/…, /en/…; the bare address picks one, and a first part
// that is no language of the site's goes to its own. An address no page has answers 404.
export default [
  index('routes/language.tsx'),
  route('brand.css', 'routes/brand.ts'),
  route('theme', 'routes/theme.ts'),
  route('robots.txt', 'routes/robots.ts'),
  route('sitemap.xml', 'routes/sitemap.ts'),
  route('me/waitlist/:id', 'routes/waitlistLink.ts'),
  route(':lang', 'routes/layout.tsx', [
    index('routes/home.tsx'),
    route('tours', 'routes/tours.tsx'),
    route('tours/:id', 'routes/tour.tsx'),
    route('tours/:id/enquiry', 'routes/tourEnquiry.tsx'),
    route('book/:departureId', 'routes/book.tsx'),
    route('bookings/:number', 'routes/booking.tsx'),
    route('private/itinerary-images/:access/:number/:id', 'routes/bookingImage.ts'),
    route('destinations', 'routes/destinations.tsx'),
    route('contact', 'routes/contact.tsx'),
    route('sign-in', 'routes/signIn.tsx'),
    route('sign-up', 'routes/signUp.tsx'),
    route('sign-out', 'routes/signOut.ts'),
    route('account/bookings/:number/receipts/:id', 'routes/receipt.ts'),
    route('account', 'routes/accountLayout.tsx', [
      index('routes/account.tsx'),
      route('bookings/:number', 'routes/accountBooking.tsx'),
      route('bookings/:number/cancel', 'routes/accountCancel.tsx'),
      route('bookings/:number/travellers', 'routes/accountTravellers.tsx'),
      route('waitlist/:id', 'routes/accountWaitlist.tsx'),
      route('profile', 'routes/profile.tsx'),
      route('settings', 'routes/settings.tsx'),
    ]),
    route('*', 'routes/missing.tsx'),
  ]),
] satisfies RouteConfig;
