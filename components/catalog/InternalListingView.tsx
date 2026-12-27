import { Ban, Box, Copy, PackageOpen, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import { PageTabsBar } from '@/components/shared/PageTabsBar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FieldLabel, RequiredMark } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAction } from '@/contexts/actionContext';
import { usePageTab } from '@/contexts/PageHeaderOutletContext';
import {
  PRODUCT_NAME_MAX_LENGTH,
  PRODUCT_CODE_MAX_LENGTH,
  PRODUCT_COST_MAX,
  PRODUCT_TYPE_MAX_LENGTH,
  PRODUCT_CATEGORY_MAX_LENGTH,
} from '@/server/utils/catalogLimits';
import { createBrowserUuid } from '@/utils/browserUuid';
import { copyName, copyCatalogCode } from '@/utils/catalogCopy';
import { useLatestRef } from '../../hooks/useLatestRef';
import api from '../../services/api';
import type { CatalogIntent } from '../../services/api/products';
import type {
  InternalProductCategory,
  InternalProductSubcategory,
  InternalProductType,
} from '../../services/api/products';
import type { Product } from '../../types';
import { formatInsertDate } from '../../utils/date';
import {
  calcProductSalePrice,
  catalogDisplayMargin,
  formatDecimal,
  formatMolPercentage,
  MOL_PERCENTAGE_DECIMALS,
  parseNumberInputValue,
  parseOptionalNumberInputValue,
  isFiniteNumber,
  roundCurrency,
} from '../../utils/numbers';
import { includeSelectedOption } from '../../utils/options';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import HeaderAddButton from '../shared/HeaderAddButton';
import Modal from '../shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '../shared/ModalLayout';
import { optionalTextColumn } from '../shared/optionalTextColumn';
import SelectControl, { type Option } from '../shared/SelectControl';
import StandardTable from '../shared/StandardTable';
import StatusBadge from '../shared/StatusBadge';
import ValidatedNumberInput from '../shared/ValidatedNumberInput';
import { exceedsCatalogLimit } from './catalogText';
import { PackagesTab } from './PackagesTab';
import { productEditBaseline } from './productEditBaseline';

export interface InternalListingViewProps {
  products: Product[];
  // When set (via a quick-view deep link), the products table opens pre-filtered
  // to this product id so the referenced record is the only row shown.
  productFilterId?: string | null;
  onAddProduct: (productData: Partial<Product>, intent?: CatalogIntent) => Promise<void>;
  onUpdateProduct: (id: string, updates: Partial<Product>, intent?: CatalogIntent) => Promise<void>;
  onDeleteProduct: (id: string, intent?: CatalogIntent) => void;
  currency: string;
  // Product Type management (mutations only - reads use api directly)
  onCreateProductType: (
    typeData: { name: string; costUnit: Product['costUnit'] },
    intent?: CatalogIntent,
  ) => Promise<void>;
  onUpdateProductType: (
    id: string,
    updates: Partial<{ name: string; costUnit: Product['costUnit'] }>,
    intent?: CatalogIntent,
  ) => Promise<void>;
  onDeleteProductType: (id: string, intent?: CatalogIntent) => Promise<void>;
  // Category/Subcategory management (mutations only - reads use api directly)
  onCreateInternalCategory: (
    categoryData: { name: string; type: string },
    intent?: CatalogIntent,
  ) => Promise<void>;
  onUpdateInternalCategory: (
    id: string,
    updates: Partial<{ name: string }>,
    intent?: CatalogIntent,
  ) => Promise<void>;
  onDeleteInternalCategory: (id: string, intent?: CatalogIntent) => Promise<void>;
  onCreateInternalSubcategory: (
    subcategoryData: {
      name: string;
      type: string;
      category: string;
    },
    intent?: CatalogIntent,
  ) => Promise<void>;
  onRenameInternalSubcategory: (
    oldName: string,
    newName: string,
    type: string,
    category: string,
    intent?: CatalogIntent,
  ) => Promise<void>;
  onDeleteInternalSubcategory: (
    name: string,
    type: string,
    category: string,
    intent?: CatalogIntent,
  ) => Promise<void>;
}

const calcMargine = (costo: number, molPercentage: number) =>
  catalogDisplayMargin(calcProductSalePrice(costo, molPercentage), costo);

const getDisplayTypeName = (typeName: string) =>
  typeName.charAt(0).toUpperCase() + typeName.slice(1);

const EMPTY_FORM_DATA: Partial<Product> = {
  name: '',
  productCode: '',
  description: '',
  costo: undefined,
  molPercentage: undefined,
  costUnit: 'unit',
  category: '',
  subcategory: '',
  type: '',
};

interface ListingState {
  // Product Types State
  productTypes: InternalProductType[];
  isLoadingTypes: boolean;
  // Type Management State
  isManageTypesModalOpen: boolean;
  editingType: InternalProductType | null;
  newTypeName: string;
  newTypeCostUnit: Product['costUnit'];
  typeError: string | null;
  isSavingType: boolean;
  // Main product modal state
  isModalOpen: boolean;
  editingProduct: Product | null;
  isDeleteConfirmOpen: boolean;
  productToDelete: Product | null;
  errors: Record<string, string>;
  serverError: string | null;
  // Category Management State
  isManageCategoriesModalOpen: boolean;
  categories: InternalProductCategory[];
  isLoadingCategories: boolean;
  editingCategory: InternalProductCategory | null;
  newCategoryName: string;
  categoryError: string | null;
  isSavingCategory: boolean;
  // Subcategory Management State
  isManageSubcategoriesModalOpen: boolean;
  subcategories: InternalProductSubcategory[];
  isLoadingSubcategories: boolean;
  editingSubcategory: InternalProductSubcategory | null;
  newSubcategoryName: string;
  subcategoryError: string | null;
  isSavingSubcategory: boolean;
  // Form State
  formData: Partial<Product>;
}

const INITIAL_LISTING_STATE: ListingState = {
  productTypes: [],
  isLoadingTypes: true,
  isManageTypesModalOpen: false,
  editingType: null,
  newTypeName: '',
  newTypeCostUnit: 'unit',
  typeError: null,
  isSavingType: false,
  isModalOpen: false,
  editingProduct: null,
  isDeleteConfirmOpen: false,
  productToDelete: null,
  errors: {},
  serverError: null,
  isManageCategoriesModalOpen: false,
  categories: [],
  isLoadingCategories: false,
  editingCategory: null,
  newCategoryName: '',
  categoryError: null,
  isSavingCategory: false,
  isManageSubcategoriesModalOpen: false,
  subcategories: [],
  isLoadingSubcategories: false,
  editingSubcategory: null,
  newSubcategoryName: '',
  subcategoryError: null,
  isSavingSubcategory: false,
  formData: EMPTY_FORM_DATA,
};

type ListingAction =
  | { type: 'merge'; patch: Partial<ListingState> }
  | { type: 'patchForm'; patch: Partial<Product> }
  | { type: 'patchErrors'; patch: Record<string, string> }
  | { type: 'setCategories'; productType: string; values: InternalProductCategory[] }
  | {
      type: 'setSubcategories';
      productType: string;
      category: string;
      values: InternalProductSubcategory[];
    };

const listingReducer = (state: ListingState, action: ListingAction): ListingState => {
  switch (action.type) {
    case 'merge':
      return { ...state, ...action.patch };
    case 'patchForm':
      return { ...state, formData: { ...state.formData, ...action.patch } };
    case 'patchErrors':
      return { ...state, errors: { ...state.errors, ...action.patch } };
    case 'setCategories':
      return state.formData.type === action.productType
        ? { ...state, categories: action.values }
        : state;
    case 'setSubcategories':
      return state.formData.type === action.productType &&
        state.formData.category === action.category
        ? { ...state, subcategories: action.values }
        : state;
    default:
      return state;
  }
};

const useInternalListingController = ({
  products,
  productFilterId,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  currency,
  onCreateProductType,
  onUpdateProductType,
  onDeleteProductType,
  onCreateInternalCategory,
  onUpdateInternalCategory,
  onDeleteInternalCategory,
  onCreateInternalSubcategory,
  onRenameInternalSubcategory,
  onDeleteInternalSubcategory,
}: InternalListingViewProps) => {
  const { t, i18n } = useTranslation(['crm', 'common']);

  const canCreate = useAction('catalog.internal_listing.create');
  const canEdit = useAction('catalog.internal_listing.update');
  const canDelete = useAction('catalog.internal_listing.delete');
  const canClassify = useAction('catalog.internal_listing.classify');
  const [savingProduct, setSavingProduct] = useState(false);

  // A quick-view deep link arrives as a product id. Resolve it to a *visible*
  // column value — the "Codice" (productCode) column, falling back to the name —
  // so the table opens with the native column filter active (a highlighted,
  // clearable filter chip) instead of an invisible hidden-column filter.
  const tableInitialFilterState = useMemo<Record<string, string[]> | undefined>(() => {
    if (!productFilterId) return undefined;
    const product = products.find((p) => p.id === productFilterId);
    if (!product) return undefined;
    // Prefer the visible "Codice" column; fall back to the name when codeless.
    const column = product.productCode ? 'productCode' : 'name';
    const value = product.productCode || product.name;
    return value ? { [column]: [value] } : undefined;
  }, [productFilterId, products]);

  const [state, dispatch] = useReducer(listingReducer, INITIAL_LISTING_STATE);
  const {
    productTypes,
    isLoadingTypes,
    isManageTypesModalOpen,
    editingType,
    newTypeName,
    newTypeCostUnit,
    typeError,
    isSavingType,
    isModalOpen,
    editingProduct,
    isDeleteConfirmOpen,
    productToDelete,
    errors,
    serverError,
    isManageCategoriesModalOpen,
    categories,
    isLoadingCategories,
    editingCategory,
    newCategoryName,
    categoryError,
    isSavingCategory,
    isManageSubcategoriesModalOpen,
    subcategories,
    isLoadingSubcategories,
    editingSubcategory,
    newSubcategoryName,
    subcategoryError,
    isSavingSubcategory,
    formData,
  } = state;

  // Going inert blurs the control that submitted the draft, including on Enter.
  const saveFocus = useRef<Element | null>(null);
  const saving = savingProduct || isSavingType || isSavingCategory || isSavingSubcategory;
  useEffect(() => {
    if (saving) return;
    const target = saveFocus.current;
    saveFocus.current = null;
    if (!(target instanceof HTMLElement) || !target.isConnected) return;
    const active = document.activeElement;
    if (active === document.body || active === target.closest('[role="dialog"]')) {
      target.focus();
    }
  }, [saving]);

  const nameTooLong = exceedsCatalogLimit(formData.name, PRODUCT_NAME_MAX_LENGTH);
  const canSaveProduct = !nameTooLong && !savingProduct && (editingProduct ? canEdit : canCreate);

  const costUnitByProductType = useMemo(
    () => new Map(productTypes.map(({ name, costUnit }) => [name, costUnit])),
    [productTypes],
  );

  const productCostUnit = (product: Product) =>
    product.supplierId
      ? product.costUnit
      : (costUnitByProductType.get(product.type) ?? product.costUnit);

  // Mirror of formData for stable useCallback closures that previously read the
  // latest value via setFormData((prev) => ...). Keeps callback identities stable
  // while still observing the newest form data.
  const formDataRef = useLatestRef(formData);

  const defaultProductType = productTypes[0];
  const defaultTypeName = defaultProductType?.name || '';
  const defaultTypeCostUnit = defaultProductType?.costUnit || 'unit';

  // Load product types on mount
  useEffect(() => {
    const loadTypes = async () => {
      try {
        const types = await api.products.listProductTypes();
        dispatch({ type: 'merge', patch: { productTypes: types } });
      } catch (err) {
        console.error('Failed to load product types:', err);
      } finally {
        dispatch({ type: 'merge', patch: { isLoadingTypes: false } });
      }
    };
    loadTypes();
  }, []);

  const categoryRequest = useRef(0);
  const subcategoryRequest = useRef(0);

  const loadCategories = useCallback(async (type: string) => {
    const request = ++categoryRequest.current;
    if (!type) {
      dispatch({ type: 'merge', patch: { categories: [], isLoadingCategories: false } });
      return [];
    }
    dispatch({ type: 'merge', patch: { isLoadingCategories: true } });
    try {
      const values = await api.products.listInternalCategories(type);
      if (request !== categoryRequest.current) return [];
      dispatch({ type: 'setCategories', productType: type, values });
      return values;
    } catch (err) {
      console.error('Failed to load categories:', err);
      return [];
    } finally {
      if (request === categoryRequest.current) {
        dispatch({ type: 'merge', patch: { isLoadingCategories: false } });
      }
    }
  }, []);

  const loadSubcategories = useCallback(async (type: string, category: string) => {
    const request = ++subcategoryRequest.current;
    if (!type || !category) {
      dispatch({ type: 'merge', patch: { subcategories: [], isLoadingSubcategories: false } });
      return;
    }
    dispatch({ type: 'merge', patch: { isLoadingSubcategories: true } });
    try {
      const values = await api.products.listInternalSubcategories(type, category);
      if (request === subcategoryRequest.current) {
        dispatch({ type: 'setSubcategories', productType: type, category, values });
      }
    } catch (err) {
      console.error('Failed to load subcategories:', err);
    } finally {
      if (request === subcategoryRequest.current) {
        dispatch({ type: 'merge', patch: { isLoadingSubcategories: false } });
      }
    }
  }, []);

  const selectFirstCategoryForType = useCallback(
    (type: string, nextCategories: InternalProductCategory[]) => {
      const firstCategory = nextCategories[0];
      if (!firstCategory) return;
      // Preserves the original guard: only auto-select when the type still matches
      // and no category is chosen yet.
      if (formDataRef.current.type !== type || formDataRef.current.category) return;
      dispatch({
        type: 'patchForm',
        patch: { category: firstCategory.name, subcategory: '' },
      });
      void loadSubcategories(type, firstCategory.name);
    },
    [formDataRef, loadSubcategories],
  );

  // Keep the same key after a lost response. New dialogs start a fresh intent.
  const retries = useRef(
    new Map<string, { signature: string; intent: CatalogIntent; pending?: Promise<void> }>(),
  );
  function submit<A extends unknown[]>(
    action: string,
    version: string | undefined,
    send: (...args: [...A, CatalogIntent]) => Promise<void> | void,
    ...data: A
  ) {
    const signature = JSON.stringify([version, data]);
    const previous = retries.current.get(action);
    if (previous?.pending && previous.signature === signature) return previous.pending;
    const intent =
      previous?.signature === signature
        ? previous.intent
        : { key: createBrowserUuid(), expectedVersion: version };
    const pending = Promise.resolve(send(...data, intent)).then(
      () => {
        if (retries.current.get(action)?.intent === intent) retries.current.delete(action);
      },
      (error) => {
        if (retries.current.get(action)?.intent === intent)
          retries.current.set(action, { signature, intent });
        throw error;
      },
    );
    retries.current.set(action, { signature, intent, pending });
    return pending;
  }
  // A local rename or removal also updates matching products on the server.
  // Track only its predicted effects, never overwrite unsaved form values.
  const propagated = useRef<Product | null>(null);
  function propagate(match: Partial<Product>, changes: Partial<Product>) {
    if (!editingProduct || editingProduct.supplierId) return;
    const base = propagated.current ?? editingProduct;
    if (
      base.id === editingProduct.id &&
      Object.entries(match).every(([key, value]) => base[key as keyof Product] === value)
    ) {
      propagated.current = { ...base, ...changes };
    }
  }
  const openAddModal = () => {
    retries.current.delete('onAddProduct');

    dispatch({
      type: 'merge',
      patch: {
        editingProduct: null,
        categories: [],
        subcategories: [],
        formData: {
          ...EMPTY_FORM_DATA,
          costUnit: defaultTypeCostUnit,
          type: defaultTypeName,
        },
        errors: {},
        serverError: null,
        isModalOpen: true,
      },
    });
    void loadSubcategories('', '');
    if (defaultTypeName) {
      void loadCategories(defaultTypeName).then((nextCategories) => {
        selectFirstCategoryForType(defaultTypeName, nextCategories);
      });
    }
  };

  const openProductModal = (product: Product, mode: 'edit' | 'clone') => {
    retries.current.delete('onUpdateProduct');
    retries.current.delete('onAddProduct');
    propagated.current = null;
    const clone = mode === 'clone';
    // Supplier products own their classification and unit independently of the internal type.
    const supplierId = clone ? product.supplierId : null;
    const typeName = product.type || (productTypes[0]?.name ?? '');
    const categoryName = product.category || '';
    dispatch({
      type: 'merge',
      patch: {
        editingProduct: clone ? null : product,
        categories: [],
        subcategories: [],
        formData: {
          name: clone
            ? copyName(product.name, products, PRODUCT_NAME_MAX_LENGTH, t('common:buttons.copy'))
            : product.name,
          productCode: clone
            ? copyCatalogCode(
                product.productCode,
                products.map((row) => row.productCode),
              )
            : product.productCode,
          description: product.description || '',
          costo: product.costo || 0,
          molPercentage: product.molPercentage || 0,
          ...(supplierId ? { supplierId } : {}),
          costUnit: productCostUnit(product),
          category: categoryName,
          subcategory: product.subcategory || '',
          type: typeName,
        },
        errors: {},
        serverError: null,
        isModalOpen: true,
      },
    });
    void loadSubcategories('', '');
    void loadCategories(typeName).then((options) => {
      if (options.some((option) => option.name === categoryName)) {
        void loadSubcategories(typeName, categoryName);
      }
    });
  };

  const handleNumericValueChange = (field: 'costo' | 'molPercentage') => (value: string) => {
    const parsed =
      field === 'costo' ? parseOptionalNumberInputValue(value) : parseNumberInputValue(value);
    dispatch({ type: 'patchForm', patch: { [field]: parsed } });
    if (errors[field]) {
      dispatch({ type: 'patchErrors', patch: { [field]: '' } });
    }
  };

  const costo = isFiniteNumber(formData.costo) ? roundCurrency(formData.costo) : undefined;
  const molPercentage = isFiniteNumber(formData.molPercentage)
    ? roundCurrency(formData.molPercentage)
    : undefined;
  const validMol = molPercentage !== undefined && molPercentage > 0 && molPercentage < 100;
  const pricing = costo !== undefined && validMol ? { cost: costo, mol: molPercentage } : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSaveProduct) return;
    dispatch({ type: 'merge', patch: { errors: {}, serverError: null } });

    const newErrors: Record<string, string> = {};
    if (!formData.name?.trim()) newErrors.name = t('common:validation.productNameRequired');

    // Validate product code
    const trimmedProductCode = formData.productCode?.trim() || '';
    if (!trimmedProductCode) {
      newErrors.productCode = t('common:validation.productCodeRequired');
    } else if (!/^[a-zA-Z0-9_-]+$/.test(trimmedProductCode)) {
      newErrors.productCode = t('common:validation.productCodeInvalid');
    }

    if (costo === undefined) newErrors.costo = t('common:validation.costRequired');
    else if (costo > PRODUCT_COST_MAX)
      newErrors.costo = t('common:validation.maxValue', { max: formatDecimal(PRODUCT_COST_MAX) });
    if (molPercentage === undefined) {
      newErrors.molPercentage = t('common:validation.molPercentageRequired');
    } else if (!validMol) {
      newErrors.molPercentage = t('common:validation.molPercentageRange');
    }
    const typeValue = formData.type;
    const isKnownType = productTypes.some((type) => type.name === typeValue);
    if (!typeValue || (productTypes.length > 0 && !isKnownType)) {
      newErrors.type = t('common:validation.typeRequired');
    }

    if (Object.keys(newErrors).length > 0) {
      dispatch({ type: 'merge', patch: { errors: newErrors } });
      return;
    }

    saveFocus.current = document.activeElement;
    setSavingProduct(true);
    try {
      const productPayload = { ...formData, costo, molPercentage };
      if (!productPayload.supplierId) delete productPayload.costUnit;
      if (editingProduct) {
        const baseline = productEditBaseline(editingProduct, propagated.current, products);
        // Do not resubmit unchanged fields from a potentially stale dialog.
        const changes = Object.fromEntries(
          Object.entries(productPayload).filter(
            ([key, value]) => value !== (baseline[key as keyof Product] ?? ''),
          ),
        );
        await submit(
          'onUpdateProduct',
          baseline.version,
          onUpdateProduct,
          editingProduct.id,
          changes,
        );
      } else {
        await submit('onAddProduct', undefined, onAddProduct, productPayload);
      }
      dispatch({ type: 'merge', patch: { isModalOpen: false } });
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes('unique')) {
        if (err.message.toLowerCase().includes('product code')) {
          dispatch({
            type: 'merge',
            patch: {
              errors: { ...newErrors, productCode: t('common:validation.productCodeUnique') },
            },
          });
        } else {
          dispatch({
            type: 'merge',
            patch: { errors: { ...newErrors, name: t('common:validation.productNameUnique') } },
          });
        }
      } else {
        dispatch({
          type: 'merge',
          patch: { serverError: err instanceof Error ? err.message : 'An error occurred' },
        });
      }
    } finally {
      setSavingProduct(false);
    }
  };

  const closeProductModal = () => {
    if (!savingProduct) dispatch({ type: 'merge', patch: { isModalOpen: false } });
  };

  const confirmDelete = (product: Product) => {
    dispatch({
      type: 'merge',
      patch: { productToDelete: product, isDeleteConfirmOpen: true },
    });
  };

  const handleDelete = async () => {
    if (productToDelete) {
      try {
        await submit(
          'delete:' + productToDelete.id,
          productToDelete.version,
          onDeleteProduct,
          productToDelete.id,
        );
      } catch (err) {
        window.alert(String(err));
        return;
      }
      dispatch({
        type: 'merge',
        patch: { isDeleteConfirmOpen: false, productToDelete: null },
      });
    }
  };

  // Category Management Handlers
  const handleOpenManageCategories = () => {
    retries.current.delete('onCreateInternalCategory');
    dispatch({
      type: 'merge',
      patch: {
        isManageCategoriesModalOpen: true,
        editingCategory: null,
        newCategoryName: '',
        categoryError: null,
      },
    });
  };

  const classificationError = (name: string, max: number, required: string) => {
    if (!name) return required;
    // Match JSON Schema and PostgreSQL character counts, including supplementary code points.
    return exceedsCatalogLimit(name, max) ? t('common:validation.maxLength', { max }) : null;
  };

  const handleSaveCategory = async () => {
    const name = newCategoryName.trim();
    const error = classificationError(
      name,
      PRODUCT_CATEGORY_MAX_LENGTH,
      t('crm:internalListing.categoryNameRequired'),
    );
    if (error) {
      dispatch({ type: 'merge', patch: { categoryError: error } });
      return;
    }

    const selectedType = formData.type || defaultTypeName;
    if (!selectedType) {
      dispatch({ type: 'merge', patch: { categoryError: t('common:validation.typeRequired') } });
      return;
    }

    saveFocus.current = document.activeElement;
    dispatch({ type: 'merge', patch: { isSavingCategory: true, categoryError: null } });

    try {
      if (editingCategory) {
        await submit(
          'onUpdateInternalCategory',
          editingCategory.version,
          onUpdateInternalCategory,
          editingCategory.id,
          { name },
        );
        propagate(
          { type: editingCategory.type, category: editingCategory.name },
          { category: name },
        );
      } else {
        await submit('onCreateInternalCategory', undefined, onCreateInternalCategory, {
          name,
          type: selectedType,
        });
      }

      // Reload categories
      await loadCategories(selectedType);

      // If the renamed category was selected, update formData
      if (
        editingCategory &&
        formData.category === editingCategory.name &&
        formData.type === editingCategory.type
      ) {
        dispatch({ type: 'patchForm', patch: { category: name } });
        void loadSubcategories(selectedType, name);
      }

      // Reset form
      dispatch({ type: 'merge', patch: { editingCategory: null, newCategoryName: '' } });
    } catch (err: unknown) {
      dispatch({
        type: 'merge',
        patch: { categoryError: err instanceof Error ? err.message : 'An error occurred' },
      });
    } finally {
      dispatch({ type: 'merge', patch: { isSavingCategory: false } });
    }
  };

  const handleEditCategory = (category: InternalProductCategory) => {
    dispatch({
      type: 'merge',
      patch: { editingCategory: category, newCategoryName: category.name, categoryError: null },
    });
  };

  const handleDeleteCategory = async (category: InternalProductCategory) => {
    if (category.hasLinkedProducts) return;

    if (category.productCount > 0) {
      const confirmed = window.confirm(
        t('crm:internalListing.deleteCategoryWithProducts', {
          count: category.productCount,
          name: category.name,
        }),
      );
      if (!confirmed) return;
    }

    try {
      await submit(
        'onDeleteInternalCategory',
        category.version,
        onDeleteInternalCategory,
        category.id,
      );

      propagate(
        { type: category.type, category: category.name },
        { category: undefined, subcategory: undefined },
      );
      // If the deleted category was selected, clear it
      if (formData.category === category.name && formData.type === category.type) {
        dispatch({ type: 'patchForm', patch: { category: '', subcategory: '' } });
        void loadSubcategories('', '');
      }

      // Reload categories
      await loadCategories(category.type);
    } catch (err: unknown) {
      dispatch({
        type: 'merge',
        patch: { categoryError: err instanceof Error ? err.message : 'An error occurred' },
      });
    }
  };

  const handleCancelCategoryEdit = () => {
    dispatch({
      type: 'merge',
      patch: { editingCategory: null, newCategoryName: '', categoryError: null },
    });
  };

  // Product Type Management Handlers
  const handleOpenManageTypes = () => {
    retries.current.delete('onCreateProductType');
    dispatch({
      type: 'merge',
      patch: {
        isManageTypesModalOpen: true,
        editingType: null,
        newTypeName: '',
        newTypeCostUnit: 'unit',
        typeError: null,
      },
    });
  };

  const handleSaveType = async () => {
    const name = newTypeName.trim();
    const error = classificationError(
      name,
      PRODUCT_TYPE_MAX_LENGTH,
      t('crm:internalListing.typeNameRequired'),
    );
    if (error) {
      dispatch({ type: 'merge', patch: { typeError: error } });
      return;
    }

    saveFocus.current = document.activeElement;
    dispatch({ type: 'merge', patch: { isSavingType: true, typeError: null } });

    try {
      if (editingType) {
        await submit(
          'onUpdateProductType',
          editingType.version,
          onUpdateProductType,
          editingType.id,
          { name, costUnit: newTypeCostUnit },
        );
        propagate({ type: editingType.name }, { type: name, costUnit: newTypeCostUnit });
      } else {
        await submit('onCreateProductType', undefined, onCreateProductType, {
          name,
          costUnit: newTypeCostUnit,
        });
      }

      // Reload types
      const types = await api.products.listProductTypes();
      dispatch({ type: 'merge', patch: { productTypes: types } });

      // If the renamed type was selected, update formData
      if (editingType && formDataRef.current.type === editingType.name) {
        dispatch({
          type: 'patchForm',
          patch: { type: name, costUnit: newTypeCostUnit },
        });
        void loadCategories(name);
        void loadSubcategories(name, formDataRef.current.category || '');
      }

      // Reset form
      dispatch({
        type: 'merge',
        patch: { editingType: null, newTypeName: '', newTypeCostUnit: 'unit' },
      });
    } catch (err: unknown) {
      dispatch({
        type: 'merge',
        patch: { typeError: err instanceof Error ? err.message : 'An error occurred' },
      });
    } finally {
      dispatch({ type: 'merge', patch: { isSavingType: false } });
    }
  };

  const handleEditType = (type: InternalProductType) => {
    dispatch({
      type: 'merge',
      patch: {
        editingType: type,
        newTypeName: type.name,
        newTypeCostUnit: type.costUnit,
        typeError: null,
      },
    });
  };

  const handleDeleteType = async (type: InternalProductType) => {
    if (type.productCount > 0 || type.categoryCount > 0) {
      dispatch({
        type: 'merge',
        patch: {
          typeError: t('crm:internalListing.typeDeleteBlocked', {
            name: type.name,
          }),
        },
      });
      return;
    }

    try {
      dispatch({ type: 'merge', patch: { typeError: null } });
      await submit('onDeleteProductType', type.version, onDeleteProductType, type.id);

      // If the deleted type was selected, clear it
      if (formData.type === type.name) {
        const remainingTypes = productTypes.filter((t) => t.id !== type.id);
        const nextType = remainingTypes[0]?.name || '';
        const nextCostUnit = remainingTypes[0]?.costUnit || 'unit';
        dispatch({
          type: 'patchForm',
          patch: {
            type: nextType,
            costUnit: nextCostUnit,
            category: '',
            subcategory: '',
          },
        });
        void loadSubcategories('', '');
        void loadCategories(nextType).then((values) =>
          selectFirstCategoryForType(nextType, values),
        );
      }

      // Reload types
      const types = await api.products.listProductTypes();
      dispatch({ type: 'merge', patch: { productTypes: types } });
    } catch (err: unknown) {
      dispatch({
        type: 'merge',
        patch: { typeError: err instanceof Error ? err.message : 'An error occurred' },
      });
    }
  };

  const handleCancelTypeEdit = () => {
    dispatch({
      type: 'merge',
      patch: { editingType: null, newTypeName: '', newTypeCostUnit: 'unit', typeError: null },
    });
  };

  // Subcategory Management Handlers
  const handleOpenManageSubcategories = () => {
    retries.current.delete('onCreateInternalSubcategory');
    if (!formData.category) return;
    dispatch({
      type: 'merge',
      patch: {
        isManageSubcategoriesModalOpen: true,
        editingSubcategory: null,
        newSubcategoryName: '',
        subcategoryError: null,
      },
    });
  };

  const handleSaveSubcategory = async () => {
    const name = newSubcategoryName.trim();
    const error = classificationError(
      name,
      PRODUCT_CATEGORY_MAX_LENGTH,
      t('crm:internalListing.subcategoryNameRequired'),
    );
    if (error) {
      dispatch({ type: 'merge', patch: { subcategoryError: error } });
      return;
    }

    const selectedType = formData.type || defaultTypeName;
    if (!selectedType) {
      dispatch({ type: 'merge', patch: { subcategoryError: t('common:validation.typeRequired') } });
      return;
    }

    saveFocus.current = document.activeElement;
    dispatch({ type: 'merge', patch: { isSavingSubcategory: true, subcategoryError: null } });

    try {
      if (editingSubcategory) {
        await submit(
          'onRenameInternalSubcategory',
          editingSubcategory.version,
          onRenameInternalSubcategory,
          editingSubcategory.name,
          name,
          selectedType,
          formData.category || '',
        );
        propagate(
          { type: selectedType, category: formData.category, subcategory: editingSubcategory.name },
          { subcategory: name },
        );
      } else {
        await submit('onCreateInternalSubcategory', undefined, onCreateInternalSubcategory, {
          name,
          type: selectedType,
          category: formData.category || '',
        });
      }

      // Reload subcategories
      await loadSubcategories(selectedType, formData.category || '');

      // If the renamed subcategory was selected, update formData
      if (editingSubcategory && formData.subcategory === editingSubcategory.name) {
        dispatch({ type: 'patchForm', patch: { subcategory: name } });
      }

      // Reset form
      dispatch({ type: 'merge', patch: { editingSubcategory: null, newSubcategoryName: '' } });
    } catch (err: unknown) {
      dispatch({
        type: 'merge',
        patch: { subcategoryError: err instanceof Error ? err.message : 'An error occurred' },
      });
    } finally {
      dispatch({ type: 'merge', patch: { isSavingSubcategory: false } });
    }
  };

  const handleEditSubcategory = (subcategory: InternalProductSubcategory) => {
    dispatch({
      type: 'merge',
      patch: {
        editingSubcategory: subcategory,
        newSubcategoryName: subcategory.name,
        subcategoryError: null,
      },
    });
  };

  const handleDeleteSubcategory = async (subcategory: InternalProductSubcategory) => {
    const selectedType = formData.type || defaultTypeName;
    if (!selectedType) {
      dispatch({ type: 'merge', patch: { subcategoryError: t('common:validation.typeRequired') } });
      return;
    }

    if (subcategory.hasLinkedProducts) return;

    if (subcategory.productCount > 0) {
      const confirmed = window.confirm(
        t('crm:internalListing.deleteSubcategoryWithProducts', {
          count: subcategory.productCount,
          name: subcategory.name,
        }),
      );
      if (!confirmed) return;
    }

    try {
      await submit(
        'onDeleteInternalSubcategory',
        subcategory.version,
        onDeleteInternalSubcategory,
        subcategory.name,
        selectedType,
        formData.category || '',
      );

      propagate(
        { type: selectedType, category: formData.category, subcategory: subcategory.name },
        { subcategory: undefined },
      );
      // If the deleted subcategory was selected, clear it
      if (formData.subcategory === subcategory.name) {
        dispatch({ type: 'patchForm', patch: { subcategory: '' } });
      }

      // Reload subcategories
      await loadSubcategories(selectedType, formData.category || '');
    } catch (err: unknown) {
      dispatch({
        type: 'merge',
        patch: { subcategoryError: err instanceof Error ? err.message : 'An error occurred' },
      });
    }
  };

  const handleCancelSubcategoryEdit = () => {
    dispatch({
      type: 'merge',
      patch: { editingSubcategory: null, newSubcategoryName: '', subcategoryError: null },
    });
  };

  // Get unique categories from the API (includes both persisted and product-derived)
  const availableCategories = useMemo(() => {
    return categories.map((c) => c.name).sort();
  }, [categories]);

  const categoryOptions = includeSelectedOption(
    availableCategories.map((name) => ({ id: name, name })),
    formData.category,
    formData.category,
  );

  // Get available subcategories based on category
  const availableSubcategories = useMemo(() => {
    return subcategories.map((s) => s.name).sort();
  }, [subcategories]);

  const subcategoryOptions = includeSelectedOption(
    availableSubcategories.map((name) => ({ id: name, name })),
    formData.subcategory,
    formData.subcategory,
  );

  // Build type options from API-loaded product types
  const typeOptions: Option[] = productTypes.map((t) => ({
    id: t.name,
    name: getDisplayTypeName(t.name),
  }));

  const handleTypeChange = (typeName: string) => {
    if (typeName === formData.type) return;
    void loadSubcategories('', '');
    const typeData = productTypes.find((t) => t.name === typeName);
    // Reset category and subcategory, then load the category list for the selected type.
    dispatch({
      type: 'merge',
      patch: {
        categories: [],
        subcategories: [],
        formData: {
          ...formData,
          type: typeName,
          costUnit: formData.supplierId ? formData.costUnit : typeData?.costUnit || 'unit',
          category: '',
          subcategory: '',
        },
        ...(errors.type ? { errors: { ...errors, type: '' } } : {}),
      },
    });
    void loadCategories(typeName).then((nextCategories) => {
      if (!editingProduct) {
        selectFirstCategoryForType(typeName, nextCategories);
      }
    });
  };

  return {
    canClassify,
    canCreate,
    canDelete,
    canEdit,
    canSaveProduct,
    nameTooLong,
    closeProductModal,
    savingProduct,
    categories,
    categoryError,
    categoryOptions,
    confirmDelete,
    productCostUnit,
    currency,
    dispatch,
    editingCategory,
    editingProduct,
    editingSubcategory,
    editingType,
    errors,
    formData,
    handleCancelCategoryEdit,
    handleCancelSubcategoryEdit,
    handleCancelTypeEdit,
    handleDelete,
    handleDeleteCategory,
    handleDeleteSubcategory,
    handleDeleteType,
    handleEditCategory,
    handleEditSubcategory,
    handleEditType,
    handleNumericValueChange,
    handleOpenManageCategories,
    handleOpenManageSubcategories,
    handleOpenManageTypes,
    handleSaveCategory,
    handleSaveSubcategory,
    handleSaveType,
    handleSubmit,
    handleTypeChange,
    i18n,
    isDeleteConfirmOpen,
    isLoadingCategories,
    isLoadingSubcategories,
    isLoadingTypes,
    isManageCategoriesModalOpen,
    isManageSubcategoriesModalOpen,
    isManageTypesModalOpen,
    isModalOpen,
    isSavingCategory,
    isSavingSubcategory,
    isSavingType,
    loadSubcategories,
    newCategoryName,
    newSubcategoryName,
    newTypeCostUnit,
    newTypeName,
    toggleProduct: (product: Product) =>
      submit('toggle:' + product.id, product.version, onUpdateProduct, product.id, {
        isDisabled: !product.isDisabled,
      }).catch((err) => window.alert(String(err))),
    openAddModal,
    openEditModal: (product: Product) => openProductModal(product, 'edit'),
    openCloneModal: (product: Product) => openProductModal(product, 'clone'),
    pricing,
    productFilterId,
    productToDelete,
    productTypes,
    products,
    serverError,
    subcategories,
    subcategoryError,
    subcategoryOptions,
    t,
    tableInitialFilterState,
    typeError,
    typeOptions,
  };
};

type InternalListingController = ReturnType<typeof useInternalListingController>;

const InternalListingView: React.FC<InternalListingViewProps> = (props) =>
  useAction('catalog.internal_listing.view') ? <InternalListingContent {...props} /> : null;

const InternalListingContent: React.FC<InternalListingViewProps> = (props) => {
  const controller = useInternalListingController(props);
  if (!useAction('catalog.internal_listing.view_packages')) {
    return <InternalListingLayout controller={controller} standalone />;
  }
  return <InternalListingTabs key={props.productFilterId ?? ''} controller={controller} />;
};

const AddProductButton = ({ controller }: { controller: InternalListingController }) => (
  <HeaderAddButton onClick={controller.openAddModal}>
    {controller.t('crm:internalListing.addProduct')}
  </HeaderAddButton>
);

const InternalListingTabs = ({ controller }: { controller: InternalListingController }) => {
  const [tab, setTab] = useState('products');
  const [actionOutlet, setActionOutlet] = useState<HTMLDivElement | null>(null);
  const productsLabel = controller.t('crm:packages.products');
  const packagesLabel = controller.t('crm:packages.title');
  usePageTab(tab === 'products' ? productsLabel : packagesLabel);

  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-6">
      <PageTabsBar
        actionRef={setActionOutlet}
        action={
          tab === 'products' && controller.canCreate && <AddProductButton controller={controller} />
        }
      >
        <TabsTrigger value="products" className="flex-none rounded-none">
          <Box className="size-4" aria-hidden="true" />
          {productsLabel}
        </TabsTrigger>
        <TabsTrigger value="packages" className="flex-none rounded-none">
          <PackageOpen className="size-4" aria-hidden="true" />
          {packagesLabel}
        </TabsTrigger>
      </PageTabsBar>
      <TabsContent value="products" className="mt-0">
        <InternalListingLayout controller={controller} />
      </TabsContent>
      <TabsContent value="packages" className="mt-0">
        <PackagesTab
          products={controller.products}
          actionOutlet={tab === 'packages' ? actionOutlet : null}
        />
      </TabsContent>
    </Tabs>
  );
};

const InternalListingLayout = ({
  controller,
  standalone,
}: {
  controller: InternalListingController;
  standalone?: boolean;
}) => (
  <div className="space-y-8">
    <InternalListingTypesModal controller={controller} />
    <InternalListingCategoriesModal controller={controller} />
    <InternalListingSubcategoriesModal controller={controller} />
    <InternalListingProductModal controller={controller} />
    <InternalListingDeleteDialog controller={controller} />
    <PageHeader
      title={controller.t('crm:internalListing.title')}
      primaryAction={
        standalone && controller.canCreate && <AddProductButton controller={controller} />
      }
    />
    <InternalListingProductsTable controller={controller} />
  </div>
);

const InternalListingModalTitle: React.FC<{
  icon: string;
  children: React.ReactNode;
}> = ({ icon, children }) => (
  <ModalTitle className="gap-3">
    <span className="flex size-8 items-center justify-center rounded-md bg-muted text-primary">
      <i className={`fa-solid ${icon}`} aria-hidden="true"></i>
    </span>
    {children}
  </ModalTitle>
);

const InternalListingLoading: React.FC = () => (
  <div className="flex items-center justify-center py-8">
    <i className="fa-solid fa-circle-notch fa-spin text-praetor text-2xl"></i>
  </div>
);

const InternalListingTypesModal: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <Modal
    isOpen={controller.isManageTypesModalOpen}
    onClose={() => controller.dispatch({ type: 'merge', patch: { isManageTypesModalOpen: false } })}
    closeOnEsc={!controller.isSavingType}
    closeOnBackdrop={!controller.isSavingType}
    zIndex={70}
  >
    <ModalContent size="2xl" inert={controller.isSavingType}>
      <ModalHeader>
        <InternalListingModalTitle icon="fa-tags">
          {controller.t('crm:internalListing.manageTypes')}
        </InternalListingModalTitle>
        <ModalCloseButton
          onClick={() =>
            controller.dispatch({ type: 'merge', patch: { isManageTypesModalOpen: false } })
          }
        />
      </ModalHeader>
      <ModalBody className="max-h-[60vh] space-y-4">
        <InternalListingTypeForm controller={controller} />
        {controller.isLoadingTypes ? (
          <InternalListingLoading />
        ) : (
          <InternalListingTypesTable controller={controller} />
        )}
      </ModalBody>
    </ModalContent>
  </Modal>
);

const InternalListingTypeForm: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <div className="space-y-3 rounded-md border border-border bg-muted/30 p-4">
    <div className="space-y-1.5">
      <FieldLabel>{controller.t('crm:internalListing.typeName')}</FieldLabel>
      <div className="flex gap-2">
        <Input
          type="text"
          value={controller.newTypeName}
          onChange={(event) =>
            controller.dispatch({ type: 'merge', patch: { newTypeName: event.target.value } })
          }
          placeholder={controller.t('crm:internalListing.typeNamePlaceholder')}
          className="flex-1"
          onKeyDown={(event) => event.key === 'Enter' && controller.handleSaveType()}
        />
        <SelectControl
          options={[
            { id: 'unit', name: controller.t('crm:internalListing.unit') },
            { id: 'hours', name: controller.t('crm:internalListing.hour') },
            { id: 'days', name: controller.t('crm:internalListing.days') },
          ]}
          value={controller.newTypeCostUnit}
          onChange={(value) =>
            controller.dispatch({
              type: 'merge',
              patch: { newTypeCostUnit: value as Product['costUnit'] },
            })
          }
          searchable={false}
          buttonClassName="py-2 text-sm w-28"
        />
      </div>
    </div>
    {controller.typeError && (
      <p className="text-red-500 text-xs font-bold">{controller.typeError}</p>
    )}
    <div className="flex justify-end gap-2">
      {controller.editingType && (
        <Button type="button" variant="outline" onClick={controller.handleCancelTypeEdit}>
          {controller.t('common:buttons.cancel')}
        </Button>
      )}
      <Button
        type="button"
        onClick={controller.handleSaveType}
        disabled={controller.isSavingType || !controller.newTypeName.trim()}
        className="w-28"
      >
        {controller.isSavingType
          ? controller.t('common:buttons.saving')
          : controller.editingType
            ? controller.t('common:buttons.update')
            : controller.t('common:buttons.add')}
      </Button>
    </div>
  </div>
);

const InternalListingTypesTable: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <StandardTable<InternalProductType>
    title={controller.t('crm:internalListing.manageTypes')}
    data={controller.productTypes}
    defaultRowsPerPage={5}
    containerClassName="shadow-none border-zinc-200 rounded-2xl"
    tableContainerClassName="max-h-[35vh] overflow-y-auto"
    emptyState={
      <div className="text-center py-6 text-zinc-500">
        <p>{controller.t('crm:internalListing.noTypes')}</p>
      </div>
    }
    columns={[
      {
        header: controller.t('crm:internalListing.name'),
        accessorFn: (row) => row.name.charAt(0).toUpperCase() + row.name.slice(1),
        cell: ({ row }) => (
          <span className="font-bold text-zinc-700">
            {row.name.charAt(0).toUpperCase() + row.name.slice(1)}
          </span>
        ),
        disableFiltering: true,
      },
      {
        header: controller.t('crm:internalListing.measurement'),
        accessorFn: (row) => getCostUnitLabel(controller, row.costUnit),
        disableFiltering: true,
      },
      {
        header: controller.t('crm:internalListing.linkedItems'),
        accessorFn: (row) => {
          const parts = [`${row.productCount} ${controller.t('crm:internalListing.products')}`];
          if (row.categoryCount > 0) {
            parts.push(`${row.categoryCount} ${controller.t('crm:internalListing.categories')}`);
          }
          return parts.join(', ');
        },
        cell: ({ row }) => (
          <span className="text-xs text-zinc-400">
            {row.productCount} {controller.t('crm:internalListing.products')}
            {row.categoryCount > 0 && (
              <>
                , {row.categoryCount} {controller.t('crm:internalListing.categories')}
              </>
            )}
          </span>
        ),
        disableFiltering: true,
      },
      {
        header: controller.t('common:labels.actions'),
        id: 'actions',
        disableSorting: true,
        disableFiltering: true,
        cell: ({ row: type }) => renderInternalListingTypeActions(controller, type),
      },
    ]}
  />
);

const renderInternalListingTypeActions = (
  controller: InternalListingController,
  type: InternalProductType,
) => {
  const isDeleteBlocked = type.productCount > 0 || type.categoryCount > 0;
  const deleteBlockedMessage = controller.t('crm:internalListing.typeDeleteBlocked', {
    name: type.name,
  });

  return renderInternalListingEditDeleteActions({
    controller,
    deleteDisabled: isDeleteBlocked,
    deleteDisabledTooltip: deleteBlockedMessage,
    onDelete: () => controller.handleDeleteType(type),
    onEdit: () => controller.handleEditType(type),
  });
};

const renderInternalListingIconAction = ({
  danger = false,
  disabled = false,
  disabledTooltip,
  icon,
  label,
  onClick,
}: {
  danger?: boolean;
  disabled?: boolean;
  disabledTooltip?: string;
  icon: string;
  label: string;
  onClick: () => void;
}) => (
  <Tooltip disabled={!disabled || !disabledTooltip}>
    <TooltipTrigger asChild>
      <span className="inline-flex">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          className={`p-1.5 rounded-lg transition-colors ${
            disabled
              ? 'text-zinc-300 cursor-not-allowed'
              : danger
                ? 'text-red-600 hover:text-red-600 hover:bg-red-50'
                : 'text-zinc-400 hover:text-praetor hover:bg-zinc-100'
          }`}
        >
          <i className={`fa-solid ${icon}`} aria-hidden="true"></i>
        </Button>
      </span>
    </TooltipTrigger>
    <TooltipContent>{disabled ? disabledTooltip : label}</TooltipContent>
  </Tooltip>
);

const renderInternalListingEditDeleteActions = ({
  controller,
  deleteDisabled,
  deleteDisabledTooltip,
  onDelete,
  onEdit,
}: {
  controller: InternalListingController;
  deleteDisabled: boolean;
  deleteDisabledTooltip: string;
  onDelete: () => void;
  onEdit: () => void;
}) => (
  <div className="flex items-center gap-1">
    {renderInternalListingIconAction({
      icon: 'fa-pen',
      label: controller.t('common:buttons.edit'),
      onClick: onEdit,
    })}
    {renderInternalListingIconAction({
      icon: 'fa-trash',
      label: controller.t('common:buttons.delete'),
      onClick: onDelete,
      disabled: deleteDisabled,
      disabledTooltip: deleteDisabledTooltip,
      danger: true,
    })}
  </div>
);

const InternalListingCategoriesModal: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <Modal
    isOpen={controller.isManageCategoriesModalOpen}
    onClose={() =>
      controller.dispatch({ type: 'merge', patch: { isManageCategoriesModalOpen: false } })
    }
    closeOnEsc={!controller.isSavingCategory}
    closeOnBackdrop={!controller.isSavingCategory}
    zIndex={70}
  >
    <ModalContent size="2xl" inert={controller.isSavingCategory}>
      <ModalHeader>
        <InternalListingModalTitle icon="fa-folder-tree">
          {controller.t('crm:internalListing.manageCategories')}
        </InternalListingModalTitle>
        <ModalCloseButton
          onClick={() =>
            controller.dispatch({ type: 'merge', patch: { isManageCategoriesModalOpen: false } })
          }
        />
      </ModalHeader>
      <ModalBody className="max-h-[60vh] space-y-4">
        <InternalListingCategoryForm controller={controller} />
        {controller.isLoadingCategories ? (
          <InternalListingLoading />
        ) : (
          <InternalListingCategoriesTable controller={controller} />
        )}
      </ModalBody>
    </ModalContent>
  </Modal>
);

const InternalListingCategoryForm: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <div className="space-y-3 rounded-md border border-border bg-muted/30 p-4">
    <div className="space-y-1.5">
      <FieldLabel>{controller.t('crm:internalListing.categoryName')}</FieldLabel>
      <Input
        type="text"
        value={controller.newCategoryName}
        onChange={(event) =>
          controller.dispatch({ type: 'merge', patch: { newCategoryName: event.target.value } })
        }
        placeholder={controller.t('crm:internalListing.categoryNamePlaceholder')}
        onKeyDown={(event) => event.key === 'Enter' && controller.handleSaveCategory()}
      />
    </div>
    {controller.categoryError && (
      <p className="text-red-500 text-xs font-bold">{controller.categoryError}</p>
    )}
    <div className="flex justify-end gap-2">
      {controller.editingCategory && (
        <Button type="button" variant="outline" onClick={controller.handleCancelCategoryEdit}>
          {controller.t('common:buttons.cancel')}
        </Button>
      )}
      <Button
        type="button"
        onClick={controller.handleSaveCategory}
        disabled={controller.isSavingCategory || !controller.newCategoryName.trim()}
      >
        {controller.isSavingCategory
          ? controller.t('common:buttons.saving')
          : controller.editingCategory
            ? controller.t('common:buttons.update')
            : controller.t('common:buttons.add')}
      </Button>
    </div>
  </div>
);

const InternalListingCategoriesTable: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <StandardTable<InternalProductCategory>
    title={controller.t('crm:internalListing.manageCategories')}
    data={controller.categories}
    defaultRowsPerPage={5}
    containerClassName="shadow-none border-zinc-200 rounded-2xl"
    tableContainerClassName="max-h-[35vh] overflow-y-auto"
    emptyState={
      <div className="text-center py-6 text-zinc-500">
        <p>{controller.t('crm:internalListing.noCategories')}</p>
      </div>
    }
    columns={[
      {
        header: controller.t('crm:internalListing.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => <span className="font-bold text-zinc-700">{row.name}</span>,
        disableFiltering: true,
      },
      {
        header: controller.t('crm:internalListing.linkedItems'),
        accessorFn: (row) => `${row.productCount} ${controller.t('crm:internalListing.products')}`,
        cell: ({ row }) => (
          <span className="text-xs text-zinc-400">
            {row.productCount} {controller.t('crm:internalListing.products')}
          </span>
        ),
        disableFiltering: true,
      },
      {
        header: controller.t('common:labels.actions'),
        id: 'actions',
        disableSorting: true,
        disableFiltering: true,
        cell: ({ row: category }) => renderInternalListingCategoryActions(controller, category),
      },
    ]}
  />
);

const renderInternalListingCategoryActions = (
  controller: InternalListingController,
  category: InternalProductCategory,
) => {
  const deleteBlockedMessage = controller.t(
    'crm:internalListing.deleteCategoryWithLinkedProducts',
    { name: category.name },
  );

  return renderInternalListingEditDeleteActions({
    controller,
    deleteDisabled: category.hasLinkedProducts,
    deleteDisabledTooltip: deleteBlockedMessage,
    onDelete: () => controller.handleDeleteCategory(category),
    onEdit: () => controller.handleEditCategory(category),
  });
};

const InternalListingSubcategoriesModal: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <Modal
    isOpen={controller.isManageSubcategoriesModalOpen}
    onClose={() =>
      controller.dispatch({ type: 'merge', patch: { isManageSubcategoriesModalOpen: false } })
    }
    closeOnEsc={!controller.isSavingSubcategory}
    closeOnBackdrop={!controller.isSavingSubcategory}
    zIndex={70}
  >
    <ModalContent size="2xl" inert={controller.isSavingSubcategory}>
      <ModalHeader>
        <InternalListingModalTitle icon="fa-folder-open">
          {controller.t('crm:internalListing.manageSubcategories')}
          <span className="text-sm font-normal text-muted-foreground">
            ({controller.formData.category})
          </span>
        </InternalListingModalTitle>
        <ModalCloseButton
          onClick={() =>
            controller.dispatch({
              type: 'merge',
              patch: { isManageSubcategoriesModalOpen: false },
            })
          }
        />
      </ModalHeader>
      <ModalBody className="max-h-[60vh] space-y-4">
        <InternalListingSubcategoryForm controller={controller} />
        {controller.isLoadingSubcategories ? (
          <InternalListingLoading />
        ) : (
          <InternalListingSubcategoriesTable controller={controller} />
        )}
      </ModalBody>
    </ModalContent>
  </Modal>
);

const InternalListingSubcategoryForm: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <div className="space-y-3 rounded-md border border-border bg-muted/30 p-4">
    <div className="space-y-1.5">
      <FieldLabel>{controller.t('crm:internalListing.subcategoryName')}</FieldLabel>
      <Input
        type="text"
        value={controller.newSubcategoryName}
        onChange={(event) =>
          controller.dispatch({ type: 'merge', patch: { newSubcategoryName: event.target.value } })
        }
        placeholder={controller.t('crm:internalListing.subcategoryNamePlaceholder')}
        onKeyDown={(event) => event.key === 'Enter' && controller.handleSaveSubcategory()}
      />
    </div>
    {controller.subcategoryError && (
      <p className="text-red-500 text-xs font-bold">{controller.subcategoryError}</p>
    )}
    <div className="flex justify-end gap-2">
      {controller.editingSubcategory && (
        <Button type="button" variant="outline" onClick={controller.handleCancelSubcategoryEdit}>
          {controller.t('common:buttons.cancel')}
        </Button>
      )}
      <Button
        type="button"
        onClick={controller.handleSaveSubcategory}
        disabled={controller.isSavingSubcategory || !controller.newSubcategoryName.trim()}
      >
        {controller.isSavingSubcategory
          ? controller.t('common:buttons.saving')
          : controller.editingSubcategory
            ? controller.t('common:buttons.update')
            : controller.t('common:buttons.add')}
      </Button>
    </div>
  </div>
);

const InternalListingSubcategoriesTable: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <StandardTable<InternalProductSubcategory>
    title={controller.t('crm:internalListing.manageSubcategories')}
    data={controller.subcategories}
    defaultRowsPerPage={5}
    containerClassName="shadow-none border-zinc-200 rounded-2xl"
    tableContainerClassName="max-h-[35vh] overflow-y-auto"
    emptyState={
      <div className="text-center py-6 text-zinc-500">
        <p>{controller.t('crm:internalListing.noSubcategories')}</p>
      </div>
    }
    columns={[
      {
        header: controller.t('crm:internalListing.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => <span className="font-bold text-zinc-700">{row.name}</span>,
        disableFiltering: true,
      },
      {
        header: controller.t('crm:internalListing.linkedItems'),
        accessorFn: (row) => `${row.productCount} ${controller.t('crm:internalListing.products')}`,
        cell: ({ row }) => (
          <span className="text-xs text-zinc-400">
            {row.productCount} {controller.t('crm:internalListing.products')}
          </span>
        ),
        disableFiltering: true,
      },
      {
        header: controller.t('common:labels.actions'),
        id: 'actions',
        disableSorting: true,
        disableFiltering: true,
        cell: ({ row: subcategory }) =>
          renderInternalListingSubcategoryActions(controller, subcategory),
      },
    ]}
  />
);

const renderInternalListingSubcategoryActions = (
  controller: InternalListingController,
  subcategory: InternalProductSubcategory,
) => {
  const deleteBlockedMessage = controller.t(
    'crm:internalListing.deleteSubcategoryWithLinkedProducts',
    { name: subcategory.name },
  );

  return renderInternalListingEditDeleteActions({
    controller,
    deleteDisabled: subcategory.hasLinkedProducts,
    deleteDisabledTooltip: deleteBlockedMessage,
    onDelete: () => controller.handleDeleteSubcategory(subcategory),
    onEdit: () => controller.handleEditSubcategory(subcategory),
  });
};

const InternalListingProductModal: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <Modal isOpen={controller.isModalOpen} onClose={controller.closeProductModal}>
    <ModalContent size="2xl" className="max-h-[90vh]">
      <form
        onSubmit={controller.handleSubmit}
        inert={controller.savingProduct}
        className="flex min-h-0 flex-1 flex-col"
      >
        <ModalHeader>
          <ModalTitle className="gap-3">
            <span className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
              {controller.editingProduct ? (
                <Pencil className="size-5" />
              ) : (
                <Plus className="size-5" />
              )}
            </span>
            {controller.editingProduct
              ? controller.t('crm:internalListing.editProductTitle')
              : controller.t('crm:internalListing.addProductTitle')}
          </ModalTitle>
          <ModalCloseButton
            onClick={controller.closeProductModal}
            disabled={controller.savingProduct}
          />
        </ModalHeader>
        <ModalBody className="flex-1 space-y-8">
          {controller.serverError && (
            <div className="flex items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm font-bold text-destructive">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
              {controller.serverError}
            </div>
          )}
          <InternalListingProductDetailsSection controller={controller} />
          <InternalListingProductPricingSection controller={controller} />
        </ModalBody>
        <ModalFooter>
          <Button
            type="button"
            variant="outline"
            onClick={controller.closeProductModal}
            disabled={controller.savingProduct}
          >
            {controller.t('common:buttons.cancel')}
          </Button>
          <Button type="submit" disabled={!controller.canSaveProduct}>
            {controller.editingProduct
              ? controller.t('crm:internalListing.updateProduct')
              : controller.t('crm:internalListing.saveProduct')}
          </Button>
        </ModalFooter>
      </form>
    </ModalContent>
  </Modal>
);

const InternalListingSectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
    <span className="size-1.5 rounded-full bg-primary"></span>
    {children}
  </h4>
);

const InternalListingProductDetailsSection: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <div className="space-y-4">
    <InternalListingSectionTitle>
      {controller.t('crm:internalListing.productDetails')}
    </InternalListingSectionTitle>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <InternalListingTextField
        label={controller.t('crm:internalListing.productName')}
        value={controller.formData.name || ''}
        error={
          controller.nameTooLong
            ? controller.t('common:validation.maxLength', { max: PRODUCT_NAME_MAX_LENGTH })
            : controller.errors.name
        }
        placeholder={controller.t('crm:internalListing.productNamePlaceholder')}
        required
        onChange={(value) => {
          controller.dispatch({ type: 'patchForm', patch: { name: value } });
          if (controller.errors.name)
            controller.dispatch({ type: 'patchErrors', patch: { name: '' } });
        }}
      />
      <InternalListingTextField
        label={controller.t('crm:internalListing.productCode')}
        maxLength={PRODUCT_CODE_MAX_LENGTH}
        value={controller.formData.productCode || ''}
        error={controller.errors.productCode}
        hint={controller.t('crm:internalListing.productCodeHint')}
        placeholder={controller.t('common:form.placeholderCode')}
        required
        onChange={(value) => {
          controller.dispatch({ type: 'patchForm', patch: { productCode: value } });
          if (controller.errors.productCode) {
            controller.dispatch({ type: 'patchErrors', patch: { productCode: '' } });
          }
        }}
      />
      <div className="col-span-full space-y-1.5">
        <FieldLabel>{controller.t('crm:internalListing.description')}</FieldLabel>
        <Textarea
          value={controller.formData.description || ''}
          onChange={(event) =>
            controller.dispatch({ type: 'patchForm', patch: { description: event.target.value } })
          }
          placeholder={controller.t('crm:internalListing.productDescriptionPlaceholder')}
          rows={2}
          className="resize-none"
        />
      </div>
      <InternalListingTypeSelect controller={controller} />
      <InternalListingCategorySelect controller={controller} />
      <InternalListingSubcategorySelect controller={controller} />
    </div>
  </div>
);

const InternalListingTextField: React.FC<{
  error?: string;
  hint?: string;
  label: string;
  maxLength?: number;
  onChange: (value: string) => void;
  placeholder: string;
  required?: boolean;
  value: string;
}> = ({ error, hint, label, maxLength, onChange, placeholder, required = false, value }) => {
  const errorId = useId();
  return (
    <div className="space-y-1.5">
      <FieldLabel required={required}>{label}</FieldLabel>
      <Input
        type="text"
        maxLength={maxLength}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={error ? 'border-destructive' : undefined}
      />
      {error && (
        <p id={errorId} className="text-red-500 text-[10px] font-bold ml-1 mt-1">
          {error}
        </p>
      )}
      {hint && <p className="text-[10px] text-zinc-400 ml-1">{hint}</p>}
    </div>
  );
};

const InternalListingFieldHeader: React.FC<{
  children: React.ReactNode;
  manageLabel: string;
  onClick?: () => void;
  manageDisabled?: boolean;
}> = ({ children, manageLabel, manageDisabled = false, onClick }) => (
  <div className="flex min-h-6 items-center justify-between gap-2">
    <FieldLabel>{children}</FieldLabel>
    {onClick && (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={onClick}
        disabled={manageDisabled}
        className="gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
      >
        <i className="fa-solid fa-gear" aria-hidden="true"></i>
        {manageLabel}
      </Button>
    )}
  </div>
);

const InternalListingTypeSelect: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => {
  const { handleOpenManageTypes } = controller;

  return (
    <div className="space-y-1.5">
      <InternalListingFieldHeader
        manageLabel={controller.t('common:buttons.manage')}
        onClick={controller.canClassify ? handleOpenManageTypes : undefined}
      >
        {controller.t('crm:internalListing.type')} <RequiredMark />
      </InternalListingFieldHeader>
      <SelectControl
        options={controller.typeOptions}
        value={controller.formData.type || (controller.productTypes[0]?.name ?? '')}
        onChange={(value) => controller.handleTypeChange(value as string)}
        searchable={false}
        buttonClassName={
          controller.errors.type ? 'py-2.5 text-sm border-destructive' : 'py-2.5 text-sm'
        }
      />
      {controller.errors.type && (
        <p className="text-red-500 text-[10px] font-bold ml-1 mt-1">{controller.errors.type}</p>
      )}
    </div>
  );
};

const InternalListingCategorySelect: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => {
  const { handleOpenManageCategories } = controller;

  return (
    <div className="space-y-1.5">
      <InternalListingFieldHeader
        manageLabel={controller.t('common:buttons.manage')}
        onClick={controller.canClassify ? handleOpenManageCategories : undefined}
      >
        {controller.t('crm:internalListing.category')}
      </InternalListingFieldHeader>
      <SelectControl
        options={controller.categoryOptions}
        value={controller.formData.category || ''}
        onChange={(value) => {
          const categoryName = value as string;
          if (categoryName === controller.formData.category) return;
          controller.dispatch({
            type: 'merge',
            patch: {
              subcategories: [],
              formData: {
                ...controller.formData,
                category: categoryName,
                subcategory: '',
              },
            },
          });
          void controller.loadSubcategories(controller.formData.type || '', categoryName);
        }}
        placeholder={controller.t(
          controller.isLoadingCategories
            ? 'common:states.loading'
            : 'crm:internalListing.selectOption',
        )}
        disabled={controller.isLoadingCategories}
        searchable={true}
      />
    </div>
  );
};

const InternalListingSubcategorySelect: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => {
  const { handleOpenManageSubcategories } = controller;

  return (
    <div className="space-y-1.5">
      <InternalListingFieldHeader
        manageLabel={controller.t('common:buttons.manage')}
        onClick={controller.canClassify ? handleOpenManageSubcategories : undefined}
        manageDisabled={!controller.categories.some((c) => c.name === controller.formData.category)}
      >
        {controller.t('crm:internalListing.subcategory')}
      </InternalListingFieldHeader>
      <SelectControl
        options={controller.subcategoryOptions}
        value={controller.formData.subcategory || ''}
        onChange={(value) =>
          controller.dispatch({ type: 'patchForm', patch: { subcategory: value as string } })
        }
        placeholder={
          !controller.formData.category
            ? controller.t('crm:internalListing.selectCategoryFirst')
            : controller.t('crm:internalListing.selectOption')
        }
        searchable={true}
        disabled={!controller.formData.category || controller.isLoadingSubcategories}
      />
    </div>
  );
};

const InternalListingProductPricingSection: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => {
  const { errors } = controller;

  return (
    <div className="space-y-4">
      <InternalListingSectionTitle>
        {controller.t('crm:internalListing.pricingAndUnit')}
      </InternalListingSectionTitle>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <InternalListingNumberField
          label={
            <>
              {controller.t('crm:internalListing.cost')} <RequiredMark />
              <span className="text-zinc-400 font-semibold">
                /{getCostUnitLabel(controller, controller.formData.costUnit)}
              </span>
            </>
          }
          value={controller.formData.costo ?? ''}
          error={errors.costo}
          onValueChange={controller.handleNumericValueChange('costo')}
          formatDecimals={2}
          aria-invalid={Boolean(errors.costo)}
        />
        <InternalListingNumberField
          label={controller.t('crm:internalListing.mol')}
          value={controller.formData.molPercentage ?? ''}
          error={errors.molPercentage}
          onValueChange={controller.handleNumericValueChange('molPercentage')}
          formatDecimals={MOL_PERCENTAGE_DECIMALS}
          required
          aria-invalid={Boolean(errors.molPercentage)}
        />
        <InternalListingCalculatedValue
          label={controller.t('crm:internalListing.salePriceCalculated')}
          value={
            controller.pricing
              ? `${formatDecimal(calcProductSalePrice(controller.pricing.cost, controller.pricing.mol))} ${
                  controller.currency
                }`
              : '--'
          }
          className="text-muted-foreground"
        />
        <InternalListingCalculatedValue
          label={controller.t('crm:internalListing.marginCalculated')}
          value={
            controller.pricing
              ? `${formatDecimal(calcMargine(controller.pricing.cost, controller.pricing.mol))} ${
                  controller.currency
                }`
              : '--'
          }
          className="text-emerald-600"
        />
      </div>
    </div>
  );
};

const InternalListingNumberField: React.FC<{
  'aria-invalid'?: boolean;
  error?: string;
  formatDecimals: number;
  label: React.ReactNode;
  onValueChange: (value: string) => void;
  required?: boolean;
  value: string | number;
}> = ({
  'aria-invalid': ariaInvalid,
  error,
  formatDecimals,
  label,
  onValueChange,
  required = false,
  value,
}) => (
  <div className="space-y-1.5">
    <FieldLabel required={required}>{label}</FieldLabel>
    <ValidatedNumberInput
      value={value}
      formatDecimals={formatDecimals}
      onValueChange={onValueChange}
      className="flex-1 min-w-0"
      aria-invalid={ariaInvalid ?? Boolean(error)}
    />
    {error && <p className="text-red-500 text-[10px] font-bold ml-1 mt-1">{error}</p>}
  </div>
);

const InternalListingCalculatedValue: React.FC<{
  className?: string;
  label: string;
  value: string;
}> = ({ className, label, value }) => (
  <div className="space-y-1.5">
    <FieldLabel>{label}</FieldLabel>
    <div
      className={`w-full rounded-md border border-border bg-muted px-4 py-2.5 text-sm font-semibold ${className ?? ''}`}
    >
      {value}
    </div>
  </div>
);

const InternalListingDeleteDialog: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <DeleteConfirmModal
    isOpen={controller.isDeleteConfirmOpen}
    onClose={() => controller.dispatch({ type: 'merge', patch: { isDeleteConfirmOpen: false } })}
    onConfirm={controller.handleDelete}
    title={controller.t('crm:internalListing.deleteProductTitle')}
    description={controller.t('crm:internalListing.deleteConfirm', {
      productName: controller.productToDelete?.name,
    })}
  />
);

const InternalListingProductsTable: React.FC<{ controller: InternalListingController }> = ({
  controller,
}) => (
  <StandardTable<Product>
    title={controller.t('crm:internalListing.title')}
    defaultRowsPerPage={5}
    data={controller.products}
    rowClassName={(product) =>
      product.isDisabled
        ? 'bg-zinc-50/50 grayscale opacity-75 hover:bg-zinc-100'
        : 'hover:bg-zinc-50/50'
    }
    onRowClick={controller.canEdit ? controller.openEditModal : undefined}
    initialFilterState={controller.tableInitialFilterState}
    suppressSavedView={Boolean(controller.productFilterId)}
    columns={getInternalListingProductColumns(controller)}
  />
);

// StandardTable saved Italian filters by label before the daily rate was renamed.
const costUnitFilterKeys = new Map([['Giorno', 'Giorni']]);

const getInternalListingProductColumns = (controller: InternalListingController) => [
  {
    header: controller.t('common:labels.name'),
    accessorKey: 'name' as const,
    filterParents: ['type', 'category', 'subcategory'],
    className: 'px-6 py-5 font-bold text-zinc-800 min-w-[200px]',
    cell: ({ row: product }: { row: Product }) => (
      <div className="font-bold text-zinc-800">{product.name}</div>
    ),
  },
  {
    header: controller.t('crm:internalListing.productCode'),
    accessorKey: 'productCode' as const,
    filterParents: ['type', 'category', 'subcategory'],
    cell: ({ row: product }: { row: Product }) => (
      <span className="font-bold text-zinc-700">{product.productCode || '-'}</span>
    ),
  },
  optionalTextColumn<Product>(controller.t('common:labels.description'), 'description'),
  {
    header: controller.t('crm:internalListing.type'),
    accessorKey: 'type' as const,
    cell: ({ row: product }: { row: Product }) => (
      <Badge
        data-standard-table-preserve-style
        variant="secondary"
        className="text-[10px] font-black uppercase tracking-wider"
      >
        {getDisplayTypeName(product.type)}
      </Badge>
    ),
    accessorFn: (row: Product) => getDisplayTypeName(row.type),
  },
  {
    header: controller.t('crm:internalListing.category'),
    accessorKey: 'category' as const,
    filterParents: ['type'],
    cell: ({ row: product }: { row: Product }) => (
      <span className="text-[11px] font-bold text-zinc-600 uppercase tracking-tight whitespace-nowrap">
        {product.category || '-'}
      </span>
    ),
  },
  {
    header: controller.t('crm:internalListing.subcategory'),
    accessorKey: 'subcategory' as const,
    filterParents: ['type', 'category'],
    cell: ({ row: product }: { row: Product }) => (
      <span className="text-[11px] font-medium text-zinc-500 whitespace-nowrap">
        {product.subcategory || '-'}
      </span>
    ),
  },
  {
    header: controller.t('crm:internalListing.cost'),
    align: 'right' as const,
    className: 'px-6 py-5 whitespace-nowrap text-right',
    accessorFn: (row: Product) => Number(row.costo),
    filterFormat: (value: unknown) => formatDecimal(Number(value)),
    cell: ({ row: product }: { row: Product }) => (
      <InternalListingCurrencyCell
        controller={controller}
        product={product}
        value={product.costo}
      />
    ),
  },
  {
    header: controller.t('crm:internalListing.unitOfMeasure'),
    id: 'costUnit',
    filterKeys: costUnitFilterKeys,
    accessorFn: (row: Product) => getInternalListingUnitLabel(controller, row),
    defaultHidden: true,
  },
  {
    header: controller.t('crm:internalListing.mol'),
    align: 'right' as const,
    className: 'px-6 py-5 whitespace-nowrap text-right',
    accessorKey: 'molPercentage' as const,
    filterFormat: (value: unknown) => formatDecimal(Number(value), MOL_PERCENTAGE_DECIMALS),
    cell: ({ row: product }: { row: Product }) => (
      <span className="text-sm font-semibold text-zinc-500">
        {formatMolPercentage(Number(product.molPercentage))}
      </span>
    ),
  },
  {
    header: controller.t('crm:internalListing.salePrice'),
    align: 'right' as const,
    className: 'px-6 py-5 whitespace-nowrap text-right',
    id: 'salePrice',
    accessorFn: (row: Product) =>
      calcProductSalePrice(Number(row.costo), Number(row.molPercentage)),
    filterFormat: (value: unknown) => formatDecimal(Number(value)),
    cell: ({ row: product, value }: { row: Product; value: unknown }) => (
      <InternalListingCurrencyCell controller={controller} product={product} value={value} />
    ),
  },
  {
    header: controller.t('crm:internalListing.margin'),
    align: 'right' as const,
    className: 'px-6 py-5 whitespace-nowrap text-right',
    id: 'margin',
    accessorFn: (row: Product) => calcMargine(Number(row.costo), Number(row.molPercentage)),
    filterFormat: (value: unknown) => formatDecimal(Number(value)),
    cell: ({ value }: { value: unknown }) => (
      <span className="text-sm font-semibold text-emerald-600">
        {formatDecimal(Number(value))} {controller.currency}
      </span>
    ),
  },
  {
    header: controller.t('crm:internalListing.insertDate'),
    id: 'createdAt',
    accessorFn: (row: Product) => row.createdAt ?? 0,
    cell: ({ value }: { value: unknown }) => (
      <span className="text-xs text-slate-500 whitespace-nowrap">
        {formatInsertDate(value as number | null, controller.i18n.language)}
      </span>
    ),
    filterFormat: (value: unknown) =>
      formatInsertDate(value as number | null, controller.i18n.language),
  },
  {
    header: controller.t('common:labels.status'),
    accessorKey: 'isDisabled' as const,
    id: 'status',
    cell: ({ row: product }: { row: Product }) => (
      <StatusBadge
        type={product.isDisabled ? 'disabled' : 'active'}
        label={
          product.isDisabled
            ? controller.t('crm:internalListing.disabled')
            : controller.t('crm:internalListing.active')
        }
      />
    ),
    accessorFn: (row: Product) =>
      row.isDisabled
        ? controller.t('crm:internalListing.disabled')
        : controller.t('crm:internalListing.active'),
  },
  {
    header: controller.t('common:labels.actions'),
    id: 'actions',
    align: 'right' as const,
    disableSorting: true,
    disableFiltering: true,
    cell: ({ row: product }: { row: Product }) =>
      renderInternalListingProductActions(controller, product),
    className: 'px-8 py-5',
  },
];

const getCostUnitLabel = (controller: InternalListingController, unit?: Product['costUnit']) => {
  if (unit === 'days') return controller.t('crm:internalListing.days');
  if (unit === 'hours') return controller.t('crm:internalListing.hour');
  return controller.t('crm:internalListing.unit');
};

const getInternalListingUnitLabel = (controller: InternalListingController, product: Product) =>
  getCostUnitLabel(controller, controller.productCostUnit(product));

const InternalListingCurrencyCell: React.FC<{
  controller: InternalListingController;
  product: Product;
  value: unknown;
}> = ({ controller, product, value }) => (
  <span className="text-sm font-semibold text-zinc-700">
    {formatDecimal(Number(value))} {controller.currency} /{' '}
    {getInternalListingUnitLabel(controller, product)}
  </span>
);

const renderInternalListingProductActions = (
  controller: InternalListingController,
  product: Product,
) => (
  <div className="flex justify-end gap-2">
    {controller.canCreate && (
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={controller.t('crm:internalListing.clone')}
        onClick={() => controller.openCloneModal(product)}
      >
        <Copy className="size-3.5" />
      </Button>
    )}
    {controller.canEdit && (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => controller.toggleProduct(product)}
        aria-label={
          product.isDisabled
            ? controller.t('crm:internalListing.enableProduct')
            : controller.t('crm:internalListing.disableProduct')
        }
      >
        {product.isDisabled ? (
          <RotateCcw className="size-3.5 text-primary" />
        ) : (
          <Ban className="size-3.5 text-amber-600" />
        )}
      </Button>
    )}
    {controller.canDelete && (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => controller.confirmDelete(product)}
        aria-label={controller.t('crm:internalListing.deleteProductTooltip')}
      >
        <Trash2 className="size-3.5 text-destructive" />
      </Button>
    )}
  </div>
);

export default InternalListingView;
