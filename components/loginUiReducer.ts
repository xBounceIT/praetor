import type { PublicSsoProvider } from '../types';

interface LoginUiState {
  showPassword: boolean;
  error: string;
  isLoading: boolean;
  ssoProviders: PublicSsoProvider[];
  failedLogoUrl: string | null;
}

type LoginUiAction =
  | { type: 'togglePassword' }
  | { type: 'setError'; error: string }
  | { type: 'setLoading'; isLoading: boolean }
  | { type: 'setSsoProviders'; providers: PublicSsoProvider[] }
  | { type: 'logoFailed'; url: string };

export const initialLoginUiState: LoginUiState = {
  showPassword: false,
  error: '',
  isLoading: false,
  ssoProviders: [],
  failedLogoUrl: null,
};

export const loginUiReducer = (state: LoginUiState, action: LoginUiAction): LoginUiState => {
  switch (action.type) {
    case 'togglePassword':
      return { ...state, showPassword: !state.showPassword };
    case 'setError':
      return { ...state, error: action.error };
    case 'setLoading':
      return { ...state, isLoading: action.isLoading };
    case 'setSsoProviders':
      return { ...state, ssoProviders: action.providers };
    case 'logoFailed':
      return { ...state, failedLogoUrl: action.url };
    default:
      return state;
  }
};
