import { type QueryKey, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';

/**
 * What every change does after it lands: refetch what it touched, and show
 * the API's message when it is refused.
 */
export const useAfterChange = (keys: QueryKey[], onDone?: () => void) => {
  const queryClient = useQueryClient();

  return {
    onSuccess: () => {
      for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
      onDone?.();
    },
    onError: (error: Error) => {
      toast({ variant: 'destructive', title: error.message });
    },
  };
};
