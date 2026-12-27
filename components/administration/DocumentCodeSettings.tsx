import { Check, FileText, Loader2, RotateCcw, Save, TriangleAlert } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useReducer, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { Translate } from '../../i18n';
import api from '../../services/api';
import { ApiError } from '../../services/api/client';
import type { DocumentCodeModuleId, DocumentCodeTemplate, RevisionCodeTemplate } from '../../types';

type EditableTemplate = DocumentCodeTemplate;
type TemplateErrorMap = Record<string, string>;

interface DocumentCodeSettingsProps {
  animationClass?: string;
}

const KNOWN_PLACEHOLDERS = new Set(['PREFIX', 'YY', 'YYYY', 'SEQ']);
const PREFIX_PATTERN = /^[A-Za-z0-9_-]+$/;
const TEMPLATE_LITERAL_PATTERN = /^[A-Za-z0-9_-]*$/;
const YEAR_PLACEHOLDER_PATTERN = /\{(?:YY|YYYY)\}/;

const persistedShape = (templates: EditableTemplate[]) =>
  JSON.stringify(
    templates.map(({ moduleId, prefix, template, sequencePadding }) => ({
      moduleId,
      prefix,
      template,
      sequencePadding,
    })),
  );

const renderPreview = (row: EditableTemplate) => {
  const year = String(new Date().getFullYear());
  return row.template
    .replaceAll('{PREFIX}', row.prefix)
    .replaceAll('{YYYY}', year)
    .replaceAll('{YY}', year.slice(-2))
    .replaceAll('{SEQ}', '1'.padStart(row.sequencePadding || 4, '0'));
};

const validateTemplates = (rows: EditableTemplate[], t: Translate): TemplateErrorMap => {
  const errors: TemplateErrorMap = {};
  for (const row of rows) {
    const prefix = row.prefix.trim();
    const template = row.template.trim();
    if (!prefix) {
      errors[`${row.moduleId}:prefix`] = t('general.documentCodes.errors.prefixRequired');
    } else if (prefix.length > 20) {
      errors[`${row.moduleId}:prefix`] = t('general.documentCodes.errors.prefixLength');
    } else if (!PREFIX_PATTERN.test(prefix)) {
      errors[`${row.moduleId}:prefix`] = t('general.documentCodes.errors.prefixPattern');
    }

    if (!template) {
      errors[`${row.moduleId}:template`] = t('general.documentCodes.errors.templateRequired');
    } else if (template.length > 120) {
      errors[`${row.moduleId}:template`] = t('general.documentCodes.errors.templateLength');
    } else if (!template.includes('{SEQ}')) {
      errors[`${row.moduleId}:template`] = t('general.documentCodes.errors.sequenceRequired');
    } else {
      for (const match of template.matchAll(/\{([^}]+)\}/g)) {
        if (!KNOWN_PLACEHOLDERS.has(match[1])) {
          errors[`${row.moduleId}:template`] = t(
            'general.documentCodes.errors.unknownPlaceholder',
            {
              placeholder: `{${match[1]}}`,
            },
          );
          break;
        }
      }
      const literalTemplateText = template.replace(/\{(?:PREFIX|YY|YYYY|SEQ)\}/g, '');
      if (!errors[`${row.moduleId}:template`] && literalTemplateText.match(/[{}]/)) {
        errors[`${row.moduleId}:template`] = t('general.documentCodes.errors.invalidPlaceholder');
      }
      if (!errors[`${row.moduleId}:template`] && !YEAR_PLACEHOLDER_PATTERN.test(template)) {
        errors[`${row.moduleId}:template`] = t('general.documentCodes.errors.yearRequired');
      }
      if (
        !errors[`${row.moduleId}:template`] &&
        !TEMPLATE_LITERAL_PATTERN.test(literalTemplateText)
      ) {
        errors[`${row.moduleId}:template`] = t('general.documentCodes.errors.templateTextPattern');
      }
    }

    if (
      !Number.isInteger(row.sequencePadding) ||
      row.sequencePadding < 1 ||
      row.sequencePadding > 9
    ) {
      errors[`${row.moduleId}:sequencePadding`] = t('general.documentCodes.errors.paddingRange');
    }
  }
  return errors;
};

const saveErrorMessage = (error: unknown, t: Translate) =>
  error instanceof ApiError && error.status === 409
    ? t('general.documentCodes.conflict')
    : error instanceof Error
      ? error.message
      : String(error);

const codeFields = ({ prefix, template, sequencePadding }: RevisionCodeTemplate) => ({
  prefix,
  template,
  sequencePadding,
});

// Only edits made after submission stay local. Other fields follow the server,
// including changes merged from another tab.
const preserveDraft = <T extends RevisionCodeTemplate>(saved: T, submitted: T, current: T): T => ({
  ...saved,
  prefix: current.prefix === submitted.prefix ? saved.prefix : current.prefix,
  template: current.template === submitted.template ? saved.template : current.template,
  sequencePadding:
    current.sequencePadding === submitted.sequencePadding
      ? saved.sequencePadding
      : current.sequencePadding,
});

const parseTemplateFieldValue = (field: 'prefix' | 'template' | 'sequencePadding', value: string) =>
  field === 'sequencePadding' ? Number.parseInt(value, 10) : value;

const updateEditableTemplate = (
  row: EditableTemplate,
  field: 'prefix' | 'template' | 'sequencePadding',
  value: string | number,
): EditableTemplate => {
  const nextRow = { ...row, [field]: value } as EditableTemplate;
  return { ...nextRow, preview: renderPreview(nextRow) };
};

interface DocumentCodeSettingsState {
  templates: EditableTemplate[];
  savedTemplates: EditableTemplate[];
  isLoading: boolean;
  isSaving: boolean;
  isSaved: boolean;
  loadError: string | null;
  saveError: string | null;
}

type DocumentCodeSettingsAction =
  | { type: 'loadSucceeded'; rows: EditableTemplate[] }
  | { type: 'loadFailed'; message: string }
  | {
      type: 'updateTemplate';
      moduleId: DocumentCodeModuleId;
      field: 'prefix' | 'template' | 'sequencePadding';
      value: string;
    }
  | { type: 'resetChanges' }
  | { type: 'saveStarted' }
  | { type: 'saveSucceeded'; rows: EditableTemplate[]; submitted: EditableTemplate[] }
  | { type: 'saveFailed'; message: string }
  | { type: 'clearSaved' };

const initialDocumentCodeSettingsState: DocumentCodeSettingsState = {
  templates: [],
  savedTemplates: [],
  isLoading: true,
  isSaving: false,
  isSaved: false,
  loadError: null,
  saveError: null,
};

const documentCodeSettingsReducer = (
  state: DocumentCodeSettingsState,
  action: DocumentCodeSettingsAction,
): DocumentCodeSettingsState => {
  switch (action.type) {
    case 'loadSucceeded':
      return {
        ...state,
        templates: action.rows,
        savedTemplates: action.rows,
        isLoading: false,
        loadError: null,
      };
    case 'loadFailed':
      return { ...state, isLoading: false, loadError: action.message };
    case 'updateTemplate': {
      const nextValue = parseTemplateFieldValue(action.field, action.value);
      return {
        ...state,
        isSaved: false,
        saveError: null,
        templates: state.templates.map((row) =>
          row.moduleId === action.moduleId
            ? updateEditableTemplate(row, action.field, nextValue)
            : row,
        ),
      };
    }
    case 'resetChanges':
      return { ...state, templates: state.savedTemplates, saveError: null, isSaved: false };
    case 'saveStarted':
      return { ...state, isSaving: true, saveError: null };
    case 'saveSucceeded': {
      const templates = action.rows.map((row) => {
        const submitted = action.submitted.find((item) => item.moduleId === row.moduleId);
        const current = state.templates.find((item) => item.moduleId === row.moduleId);
        if (!submitted || !current || current === submitted) return row;
        const draft = preserveDraft(row, submitted, current);
        return { ...draft, preview: renderPreview(draft) };
      });
      return {
        ...state,
        templates,
        savedTemplates: action.rows,
        isSaving: false,
        isSaved: persistedShape(templates) === persistedShape(action.rows),
      };
    }
    case 'saveFailed':
      return { ...state, isSaving: false, saveError: action.message };
    case 'clearSaved':
      return { ...state, isSaved: false };
  }
};

const codeShape = (value: RevisionCodeTemplate) => JSON.stringify(codeFields(value));

const renderRevisionPreview = (value: RevisionCodeTemplate) =>
  value.template
    .replaceAll('{PREFIX}', value.prefix)
    .replaceAll('{SEQ}', '1'.padStart(value.sequencePadding || 1, '0'));

const RevisionCodeSettings = () => {
  const { t } = useTranslation('settings');
  const [value, setValue] = useState<RevisionCodeTemplate | null>(null);
  const [savedValue, setSavedValue] = useState<RevisionCodeTemplate | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.revisionCodeTemplate
      .get()
      .then((result) => {
        if (cancelled) return;
        setValue(result);
        setSavedValue(result);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isSaved) return;
    const timeoutId = window.setTimeout(() => setIsSaved(false), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [isSaved]);

  const validationError = useMemo(() => {
    if (!value) return null;
    if (!/^[A-Za-z0-9_-]{0,20}$/.test(value.prefix)) {
      return t('general.documentCodes.revisions.errors.prefix');
    }
    if (
      value.template.length < 5 ||
      value.template.length > 100 ||
      !value.template.includes('{SEQ}')
    ) {
      return t('general.documentCodes.revisions.errors.template');
    }
    const literal = value.template.replaceAll('{PREFIX}', '').replaceAll('{SEQ}', '');
    if (!/^[A-Za-z0-9 _-]*$/.test(literal) || /\{[^}]*\}/.test(literal)) {
      return t('general.documentCodes.revisions.errors.placeholder');
    }
    if (
      !Number.isInteger(value.sequencePadding) ||
      value.sequencePadding < 1 ||
      value.sequencePadding > 12
    ) {
      return t('general.documentCodes.revisions.errors.padding');
    }
    if (renderRevisionPreview(value).length > 50) {
      return t('general.documentCodes.revisions.errors.length');
    }
    return null;
  }, [t, value]);

  if (loadError) {
    return (
      <Alert variant="destructive">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle>{t('general.documentCodes.revisions.loadFailed')}</AlertTitle>
        <AlertDescription>{loadError}</AlertDescription>
      </Alert>
    );
  }

  if (!value || !savedValue) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        {t('general.documentCodes.revisions.loading')}
      </div>
    );
  }

  const hasChanges = codeShape(value) !== codeShape(savedValue);
  const update = (patch: Partial<RevisionCodeTemplate>) => {
    setValue((current) =>
      current
        ? {
            ...current,
            ...patch,
            preview: renderRevisionPreview({ ...current, ...patch }),
          }
        : current,
    );
    setSaveError(null);
    setIsSaved(false);
  };
  const handleSave = async () => {
    if (!hasChanges || validationError || isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const updated = await api.revisionCodeTemplate.update({
        ...codeFields(value),
        expected: codeFields(savedValue),
      });
      setValue((current) => (current ? preserveDraft(updated, value, current) : updated));
      setSavedValue(updated);
      setIsSaved(true);
    } catch (error) {
      setSaveError(saveErrorMessage(error, t));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="space-y-4 border-t border-border pt-6">
      <div>
        <h3 className="text-sm font-semibold">{t('general.documentCodes.revisions.title')}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('general.documentCodes.revisions.description')}
        </p>
      </div>
      {(saveError || validationError) && (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden="true" />
          <AlertDescription>{saveError ?? validationError}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-[1fr_2fr_7rem_1fr]">
        <Field>
          <FieldLabel htmlFor="revision-prefix">{t('general.documentCodes.prefix')}</FieldLabel>
          <Input
            id="revision-prefix"
            value={value.prefix}
            onChange={(event) => update({ prefix: event.target.value })}
            className="font-mono"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="revision-template">{t('general.documentCodes.template')}</FieldLabel>
          <Input
            id="revision-template"
            value={value.template}
            onChange={(event) => update({ template: event.target.value })}
            className="font-mono"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="revision-padding">
            {t('general.documentCodes.sequenceDigits')}
          </FieldLabel>
          <Input
            id="revision-padding"
            type="number"
            min={1}
            max={12}
            value={value.sequencePadding}
            onChange={(event) =>
              update({ sequencePadding: Number.parseInt(event.target.value, 10) })
            }
            className="font-mono"
          />
        </Field>
        <Field>
          <FieldLabel>{t('general.documentCodes.preview')}</FieldLabel>
          <div className="flex h-9 items-center rounded-md border border-border bg-muted/40 px-3 font-mono text-sm">
            {renderRevisionPreview(value)}
          </div>
        </Field>
      </div>
      <FieldDescription>
        {t('general.documentCodes.revisions.placeholdersDescription')}
      </FieldDescription>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => setValue(savedValue)}
          disabled={!hasChanges || isSaving}
        >
          <RotateCcw aria-hidden="true" />
          {t('general.documentCodes.reset')}
        </Button>
        <Button
          type="button"
          onClick={handleSave}
          disabled={!hasChanges || Boolean(validationError) || isSaving}
        >
          {isSaving ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : isSaved && !hasChanges ? (
            <Check aria-hidden="true" />
          ) : (
            <Save aria-hidden="true" />
          )}
          {isSaving
            ? t('general.saving')
            : isSaved && !hasChanges
              ? t('general.changesSaved')
              : t('general.saveConfiguration')}
        </Button>
      </div>
    </section>
  );
};

const DocumentCodeSettings: React.FC<DocumentCodeSettingsProps> = ({ animationClass }) => {
  const { t } = useTranslation('settings');
  const [
    { templates, savedTemplates, isLoading, isSaving, isSaved, loadError, saveError },
    dispatchSettings,
  ] = useReducer(documentCodeSettingsReducer, initialDocumentCodeSettingsState);

  useEffect(() => {
    let cancelled = false;
    api.documentCodeTemplates
      .list()
      .then((rows) => {
        if (cancelled) return;
        dispatchSettings({ type: 'loadSucceeded', rows });
      })
      .catch((error) => {
        if (!cancelled) {
          dispatchSettings({
            type: 'loadFailed',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isSaved) return;
    const timeoutId = window.setTimeout(() => dispatchSettings({ type: 'clearSaved' }), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [isSaved]);

  const errors = useMemo(() => validateTemplates(templates, t), [templates, t]);
  const hasErrors = Object.keys(errors).length > 0;
  const templatesShape = useMemo(() => persistedShape(templates), [templates]);
  const savedTemplatesShape = useMemo(() => persistedShape(savedTemplates), [savedTemplates]);
  const hasChanges = templatesShape !== savedTemplatesShape;

  const updateTemplate = (
    moduleId: DocumentCodeModuleId,
    field: 'prefix' | 'template' | 'sequencePadding',
    value: string,
  ) => {
    dispatchSettings({ type: 'updateTemplate', moduleId, field, value });
  };

  const handleReset = () => {
    dispatchSettings({ type: 'resetChanges' });
  };

  const handleSave = async () => {
    if (hasErrors || isSaving || !hasChanges) return;
    dispatchSettings({ type: 'saveStarted' });
    try {
      const changes = templates.flatMap((row, index) => {
        const saved = savedTemplates[index];
        if (codeShape(row) === codeShape(saved)) return [];
        return [
          {
            moduleId: row.moduleId,
            prefix: row.prefix.trim(),
            template: row.template.trim(),
            sequencePadding: row.sequencePadding,
            expected: codeFields(saved),
          },
        ];
      });
      const updated = await api.documentCodeTemplates.update(changes);
      dispatchSettings({ type: 'saveSucceeded', rows: updated, submitted: templates });
    } catch (error) {
      dispatchSettings({
        type: 'saveFailed',
        message: saveErrorMessage(error, t),
      });
    }
  };

  const moduleLabel = (row: EditableTemplate) =>
    t(`general.documentCodes.modules.${row.moduleId}`, { defaultValue: row.label });

  if (isLoading) {
    return (
      <Card
        className={cn(
          'gap-0 overflow-hidden rounded-lg border-border bg-background py-0',
          animationClass,
        )}
      >
        <CardContent className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          {t('general.documentCodes.loading')}
        </CardContent>
      </Card>
    );
  }

  if (loadError) {
    return (
      <Alert variant="destructive" className={animationClass}>
        <TriangleAlert aria-hidden="true" />
        <AlertTitle>{t('general.documentCodes.loadFailed')}</AlertTitle>
        <AlertDescription>{loadError}</AlertDescription>
      </Alert>
    );
  }

  return (
    <Card
      className={cn(
        'gap-0 overflow-hidden rounded-lg border-border bg-background py-0',
        animationClass,
      )}
    >
      <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
        <CardTitle className="flex items-center gap-3 text-base">
          <FileText aria-hidden="true" className="size-4 text-praetor" />
          {t('general.documentCodes.title')}
        </CardTitle>
        <CardDescription>{t('general.documentCodes.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-6">
        <Alert>
          <FileText aria-hidden="true" />
          <AlertTitle>{t('general.documentCodes.placeholdersTitle')}</AlertTitle>
          <AlertDescription>{t('general.documentCodes.placeholdersDescription')}</AlertDescription>
        </Alert>

        {saveError && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t('general.documentCodes.saveFailed')}</AlertTitle>
            <AlertDescription>{saveError}</AlertDescription>
          </Alert>
        )}

        <div className="overflow-x-auto rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-[12rem]">{t('general.documentCodes.module')}</TableHead>
                <TableHead className="min-w-[9rem]">{t('general.documentCodes.prefix')}</TableHead>
                <TableHead className="min-w-[14rem]">
                  {t('general.documentCodes.template')}
                </TableHead>
                <TableHead className="min-w-[7rem]">
                  {t('general.documentCodes.sequenceDigits')}
                </TableHead>
                <TableHead className="min-w-[10rem]">
                  {t('general.documentCodes.preview')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.map((row) => {
                const prefixError = errors[`${row.moduleId}:prefix`];
                const templateError = errors[`${row.moduleId}:template`];
                const paddingError = errors[`${row.moduleId}:sequencePadding`];
                return (
                  <TableRow key={row.moduleId}>
                    <TableCell className="whitespace-normal font-medium">
                      {moduleLabel(row)}
                    </TableCell>
                    <TableCell className="align-top">
                      <Field data-invalid={Boolean(prefixError)}>
                        <FieldLabel className="sr-only" htmlFor={`${row.moduleId}-prefix`}>
                          {t('general.documentCodes.prefix')}
                        </FieldLabel>
                        <Input
                          id={`${row.moduleId}-prefix`}
                          value={row.prefix}
                          onChange={(event) =>
                            updateTemplate(row.moduleId, 'prefix', event.target.value)
                          }
                          aria-invalid={Boolean(prefixError)}
                          className="h-8 font-mono text-xs"
                        />
                        <FieldError className="text-xs">{prefixError}</FieldError>
                      </Field>
                    </TableCell>
                    <TableCell className="align-top">
                      <Field data-invalid={Boolean(templateError)}>
                        <FieldLabel className="sr-only" htmlFor={`${row.moduleId}-template`}>
                          {t('general.documentCodes.template')}
                        </FieldLabel>
                        <Input
                          id={`${row.moduleId}-template`}
                          value={row.template}
                          onChange={(event) =>
                            updateTemplate(row.moduleId, 'template', event.target.value)
                          }
                          aria-invalid={Boolean(templateError)}
                          className="h-8 font-mono text-xs"
                        />
                        <FieldError className="text-xs">{templateError}</FieldError>
                      </Field>
                    </TableCell>
                    <TableCell className="align-top">
                      <Field data-invalid={Boolean(paddingError)}>
                        <FieldLabel className="sr-only" htmlFor={`${row.moduleId}-padding`}>
                          {t('general.documentCodes.sequenceDigits')}
                        </FieldLabel>
                        <Input
                          id={`${row.moduleId}-padding`}
                          type="number"
                          min={1}
                          max={9}
                          value={Number.isFinite(row.sequencePadding) ? row.sequencePadding : ''}
                          onChange={(event) =>
                            updateTemplate(row.moduleId, 'sequencePadding', event.target.value)
                          }
                          aria-invalid={Boolean(paddingError)}
                          className="h-8 w-20 font-mono text-xs"
                        />
                        <FieldError className="text-xs">{paddingError}</FieldError>
                      </Field>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {hasErrors ? renderPreview(row) : row.preview || renderPreview(row)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <FieldDescription>{t('general.documentCodes.manualOverride')}</FieldDescription>

        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleReset}
            disabled={!hasChanges || isSaving}
          >
            <RotateCcw aria-hidden="true" />
            {t('general.documentCodes.reset')}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={!hasChanges || hasErrors || isSaving}
          >
            {isSaving ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : isSaved ? (
              <Check aria-hidden="true" />
            ) : (
              <Save aria-hidden="true" />
            )}
            {isSaving
              ? t('general.saving')
              : isSaved
                ? t('general.changesSaved')
                : t('general.saveConfiguration')}
          </Button>
        </div>

        <RevisionCodeSettings />
      </CardContent>
    </Card>
  );
};

export default DocumentCodeSettings;
