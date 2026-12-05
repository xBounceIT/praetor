import { createContext } from 'react';
import type { TablePageSize } from '../utils/tablePageSize';

export const TablePageSizeContext = createContext<TablePageSize | null>(null);
