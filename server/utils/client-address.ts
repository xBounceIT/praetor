export const formatClientAddress = ({
  civicNumber,
  line,
  cap,
  state,
  province,
  country,
}: {
  civicNumber: string | null;
  line: string | null;
  cap: string | null;
  state: string | null;
  province: string | null;
  country: string | null;
}) => {
  const street = [line, civicNumber].filter(Boolean).join(' ').trim();
  const locality = [cap, state].filter(Boolean).join(' ').trim();
  const provinceChunk = province ? `(${province})` : '';
  return [street, [locality, provinceChunk].filter(Boolean).join(' ').trim(), country]
    .filter((chunk): chunk is string => Boolean(chunk?.trim()))
    .join(', ');
};

type AddressInput = Partial<
  Record<
    | 'address'
    | 'addressLine'
    | 'addressCountry'
    | 'addressProvince'
    | 'addressCap'
    | 'addressState'
    | 'addressCivicNumber',
    string | null
  >
>;

export const buildAddress = (fields: AddressInput) =>
  formatClientAddress({
    line: fields.addressLine ?? null,
    civicNumber: fields.addressCivicNumber ?? null,
    cap: fields.addressCap ?? null,
    state: fields.addressState ?? null,
    province: fields.addressProvince ?? null,
    country: fields.addressCountry ?? null,
  });

export const addressFields = (formData: AddressInput) => ({
  addressCountry: formData.addressCountry?.trim() || '',
  addressState: formData.addressState?.trim() || '',
  addressCap: formData.addressCap?.trim() || '',
  addressProvince: formData.addressProvince?.trim() || '',
  addressCivicNumber: formData.addressCivicNumber?.trim() || '',
  addressLine: formData.addressLine?.trim() || '',
});

// Legacy records can mix free text with structured fields. Remove only matching
// trailing components, keeping the rest of the address as the editable street.
export const editAddressFields = (client: AddressInput) => {
  const fields = addressFields(client);
  if (fields.addressLine || !client.address) return fields;
  const { addressCountry, addressProvince, addressState, addressCap, addressCivicNumber } = fields;
  let street = client.address.trim();
  const stripSuffix = (part: string, separator: string) => {
    const suffix = separator + part;
    if (!part || (street !== part && !street.endsWith(suffix))) return false;
    street = street === part ? '' : street.slice(0, -suffix.length).trim();
    return true;
  };
  stripSuffix(addressCountry, ', ');
  const locality = buildAddress({ addressProvince, addressState, addressCap });
  if (!stripSuffix(locality, ', ')) stripSuffix(addressState, ', ');
  stripSuffix(addressCivicNumber, ' ');
  return { ...fields, addressLine: street };
};
