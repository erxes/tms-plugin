import { Form } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { LanguagesField, PickList } from './choices.tsx';
import { type Choices, MOST_PLACES, MOST_TOURS, type SiteWebsite } from './draft.ts';
import { ColourField, PictureField, LineField, WordsField } from './fields.tsx';

// The website's draft, card by card, in the order a company sets it up: who it is, its home page,
// how to reach it, its languages and search listing, and its footer.

export const BrandCard = () => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Brand')}
      description={t('Your company’s name, logo and colours, on every page of the website.')}
    >
      <LineField name="name" label={t('Name on the website')} maxLength={80} />
      <div className="grid gap-4 md:grid-cols-2">
        <PictureField
          name="logoFileId"
          label={t('Logo')}
          hint={t(
            'In the page header. A wide PNG or SVG with a see-through background works best.',
          )}
        />
        <PictureField
          name="faviconFileId"
          label={t('Browser tab icon')}
          hint={t('A small square picture, 512 × 512 pixels or more.')}
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <ColourField
          name="colours.primary"
          label={t('Main colour')}
          hint={t('Buttons and links. Text on it turns black or white, whichever reads better.')}
        />
        <ColourField
          name="colours.accent"
          label={t('Second colour')}
          hint={t('Badges and highlights. The website darkens it where text needs more contrast.')}
        />
      </div>
    </Form.Section>
  );
};

export const HomeCard = ({
  choices,
  offSale,
}: {
  choices: Choices | undefined;
  offSale: SiteWebsite['offSale'];
}) => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Home page')}
      description={t('The first page visitors see. Empty fields show the website’s own words.')}
    >
      <PictureField
        name="heroFileId"
        label={t('Top picture')}
        hint={t(
          'A wide landscape photo, 1920 pixels across or more. Without one, a tour’s cover shows.',
        )}
        wide
      />
      <WordsField name="headline" label={t('Headline')} maxLength={120} />
      <WordsField name="intro" label={t('Introduction')} maxLength={300} rows={2} />
      <PickList
        name="featuredTourIds"
        label={t('Featured tours')}
        hint={t('Without any, the newest tours show.')}
        empty={t('No tours are on sale on this channel yet.')}
        options={choices?.tours ?? []}
        most={MOST_TOURS}
        gone={offSale}
      />
      <PickList
        name="destinations"
        label={t('Destinations to highlight')}
        hint={t('Without any, the places most tours go show.')}
        empty={t('The channel’s tours list no destinations yet.')}
        options={(choices?.destinations ?? []).map((place) => ({ id: place, name: place }))}
        most={MOST_PLACES}
      />
      <WordsField
        name="about"
        label={t('About your company')}
        hint={t('Shown on the home page and the About page.')}
        maxLength={2000}
        rows={5}
      />
    </Form.Section>
  );
};

const SOCIAL = [
  ['facebook', 'Facebook'],
  ['instagram', 'Instagram'],
  ['youtube', 'YouTube'],
  ['tiktok', 'TikTok'],
  ['x', 'X'],
] as const;

export const ContactCard = () => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Contact')}
      description={t(
        'Only what you fill in shows. The Contact page appears once there is a way to reach you.',
      )}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <LineField name="email" type="email" label={t('Email')} maxLength={200} />
        <LineField name="phone" type="tel" label={t('Phone')} maxLength={40} />
      </div>
      <WordsField name="address" label={t('Address')} maxLength={200} rows={2} />
      <div className="grid gap-4 md:grid-cols-2">
        {SOCIAL.map(([network, name]) => (
          <LineField
            key={network}
            name={`social.${network}`}
            type="url"
            label={name}
            placeholder="https://"
            maxLength={500}
          />
        ))}
      </div>
    </Form.Section>
  );
};

export const LanguagesCard = () => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Languages and search')}
      description={t('The languages the website speaks, and how search engines list it.')}
    >
      <LanguagesField />
      <WordsField
        name="seoTitle"
        label={t('Title in search results')}
        hint={t('Up to 70 characters. Without one, the website’s name shows.')}
        maxLength={70}
      />
      <WordsField
        name="seoDescription"
        label={t('Description in search results')}
        hint={t('Up to 160 characters. Without one, the introduction shows.')}
        maxLength={160}
        rows={2}
      />
    </Form.Section>
  );
};

export const FooterCard = () => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Footer and policies')}
      description={t('Links to your own policy pages. The footer shows only the ones you give.')}
    >
      <WordsField name="footer" label={t('Footer text')} maxLength={300} rows={2} />
      <div className="grid gap-4 md:grid-cols-3">
        <LineField
          name="legal.terms"
          type="url"
          label={t('Terms')}
          placeholder="https://"
          maxLength={500}
        />
        <LineField
          name="legal.privacy"
          type="url"
          label={t('Privacy policy')}
          placeholder="https://"
          maxLength={500}
        />
        <LineField
          name="legal.booking"
          type="url"
          label={t('Booking policy')}
          placeholder="https://"
          maxLength={500}
        />
      </div>
    </Form.Section>
  );
};
