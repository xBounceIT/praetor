import { createContext } from 'react';
import type { Settings } from '../services/api/contracts';

export type Density = NonNullable<Settings['density']>;
export const DensityContext = createContext<Density>('standard');
