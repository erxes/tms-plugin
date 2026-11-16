import { TaxBuyer } from '@erxes/core-contract';
import { z } from 'zod';

/**
 * Who the receipt is for: a company by its registration or tax number, or a
 * person by their eBarimt number. None: a person. `taxReceipt: false`: no receipt.
 */
export const BuyerFields = z.object({
  companyNo: TaxBuyer.shape.companyNo,
  consumerNo: TaxBuyer.shape.consumerNo,
  taxReceipt: z.boolean().optional(),
});

type Buyer = z.infer<typeof BuyerFields>;

/** Adds the buyer checks to an input that spreads `BuyerFields`. */
export const checkBuyer = <T extends z.ZodType<Buyer>>(input: T) =>
  input
    .refine((buyer) => !(buyer.companyNo && buyer.consumerNo), {
      message: 'A company or a person, not both',
      path: ['consumerNo'],
    })
    .refine((buyer) => buyer.taxReceipt !== false || !(buyer.companyNo || buyer.consumerNo), {
      message: 'No receipt names no buyer',
      path: ['taxReceipt'],
    });

/** Core's `taxBuyer`; undefined for a person with no eBarimt number. */
export const taxBuyerOf = ({ companyNo, consumerNo }: Buyer) =>
  companyNo || consumerNo ? { companyNo, consumerNo } : undefined;
