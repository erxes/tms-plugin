import { useOpenRecord } from 'erxes-ui';
import { useNavigate } from 'react-router-dom';
import { useChannelLink } from '@/channels/useChannel.ts';
import { detailPath, type RecordType, TOUR } from './records.ts';

export const tourPath = detailPath(TOUR);
export const builderPath = (id: string) => `${tourPath(id)}/builder`;

/** Tours open on their own page. Other records keep the host's panel and Back stack. */
export const useRecordNavigation = () => {
  const { open } = useOpenRecord();
  const navigate = useNavigate();
  const link = useChannelLink();

  return {
    openRecord: (contentType: RecordType, contentId: string) => {
      if (contentType === TOUR) void navigate(link(tourPath(contentId)));
      else open({ contentType, contentId });
    },
    openBuilder: (id: string) => void navigate(link(builderPath(id))),
  };
};
