import { TaxBuyer } from '@erxes/core-contract';
import { z } from 'zod';

/** Who the receipt is for: a company by its registration or tax number, or a person by their eBarimt number. None: a person. */
export const BuyerFields = z.object({
  companyNo: TaxBuyer.shape.companyNo,
  consumerNo: TaxBuyer.shape.consumerNo,
});

export const oneBuyer = (input: z.infer<typeof BuyerFields>) =>
  !(input.companyNo && input.consumerNo);

export const ONE_BUYER = { message: 'A company or a person, not both', path: ['consumerNo'] };

/** Core's `taxBuyer`; undefined for a person with no eBarimt number. */
export const taxBuyerOf = ({ companyNo, consumerNo }: z.infer<typeof BuyerFields>) =>
  companyNo || consumerNo ? { companyNo, consumerNo } : undefined;
