export interface FilterValues {
  name: string;
  venue: string;
  category: string;
  fromDate: string;
  toDate: string;
  minPrice: string;
  maxPrice: string;
}

export const EMPTY_FILTER_VALUES: FilterValues = {
  name: '',
  venue: '',
  category: '',
  fromDate: '',
  toDate: '',
  minPrice: '',
  maxPrice: ''
};
