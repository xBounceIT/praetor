import type { LucideIcon } from 'lucide-react';
import { Info } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Translate } from '../../i18n';
import type {
  ImportWorkbookEntity,
  ImportFieldDefinition,
  ImportWorkbookIssue,
} from '../../utils/entityImportWorkbook';
import { ModalCloseButton, ModalDescription, ModalHeader, ModalTitle } from '../shared/ModalLayout';

export const BulkDialogHeader = ({
  icon: Icon,
  title,
  description,
  disabled,
  onClose,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  disabled: boolean;
  onClose: () => void;
}) => (
  <ModalHeader>
    <div>
      <ModalTitle>
        <Icon className="size-5" />
        {title}
      </ModalTitle>
      <ModalDescription>{description}</ModalDescription>
    </div>
    <ModalCloseButton onClick={onClose} disabled={disabled} />
  </ModalHeader>
);

export const WorkbookStructureTable = ({
  fields,
  requiredFields,
  entity,
  t,
}: {
  fields: ImportFieldDefinition<string>[];
  requiredFields: readonly string[];
  entity: ImportWorkbookEntity;
  t: Translate;
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-sm font-semibold">{t(`crm:${entity}.bulk.excel.structureTitle`)}</h3>
      <span className="text-xs text-muted-foreground">
        {t(`crm:${entity}.bulk.excel.requiredFields`, {
          fields: requiredFields.join(', '),
        })}
      </span>
    </div>
    <div className="max-h-[42vh] overflow-auto rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t(`crm:${entity}.bulk.excel.keyColumn`)}</TableHead>
            <TableHead>{t(`crm:${entity}.bulk.excel.fieldColumn`)}</TableHead>
            <TableHead>{t(`crm:${entity}.bulk.excel.requiredColumn`)}</TableHead>
            <TableHead>{t(`crm:${entity}.bulk.excel.acceptedColumn`)}</TableHead>
            <TableHead>{t(`crm:${entity}.bulk.excel.exampleColumn`)}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {fields.map((field) => (
            <TableRow key={field.key}>
              <TableCell className="font-mono text-xs">{field.key}</TableCell>
              <TableCell>{field.label}</TableCell>
              <TableCell>
                {field.required ? t('common:boolean.yes') : t('common:boolean.no')}
              </TableCell>
              <TableCell className="max-w-80 whitespace-normal text-xs text-muted-foreground">
                {field.accepted}
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">{field.example || '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  </div>
);

export type WorkbookReportIssue = { line?: number; messages: string[] };

export type WorkbookImportReport = {
  succeeded: number;
  failed: number;
  issues: WorkbookReportIssue[];
};

const WorkbookIssueList = ({
  issues,
  t,
  entity,
}: {
  issues: WorkbookReportIssue[];
  t: Translate;
  entity: ImportWorkbookEntity;
}) => {
  if (issues.length === 0) return null;
  return (
    <ul className="mt-2 list-disc space-y-1 pl-5">
      {issues.map((issue) => (
        <li key={`${issue.line ?? 'file'}-${issue.messages.join('|')}`}>
          {issue.line ? `${t(`crm:${entity}.bulk.excel.rowLabel`, { row: issue.line })}: ` : ''}
          {issue.messages.join('; ')}
        </li>
      ))}
    </ul>
  );
};

export const WorkbookImportStatus = ({
  entity,
  t,
  fileError,
  fatalIssues,
  issueMessage,
  rowCount,
  structuralIssues,
  report,
}: {
  entity: ImportWorkbookEntity;
  t: Translate;
  fileError: string | null;
  fatalIssues: ImportWorkbookIssue[];
  issueMessage: (issue: ImportWorkbookIssue, t: Translate) => string;
  rowCount?: number;
  structuralIssues: WorkbookReportIssue[];
  report: WorkbookImportReport | null;
}) => (
  <>
    {' '}
    {(fileError || fatalIssues.length > 0) && (
      <Alert variant="destructive">
        <Info className="size-4" />
        <AlertTitle>{t(`crm:${entity}.bulk.excel.invalidFile`)}</AlertTitle>
        <AlertDescription>
          {fileError && <p>{fileError}</p>}
          {fatalIssues.map((issue) => (
            <p key={`${issue.code}-${issue.line ?? 'file'}-${issue.field ?? ''}`}>
              {issueMessage(issue, t)}
            </p>
          ))}
        </AlertDescription>
      </Alert>
    )}
    {rowCount !== undefined && fatalIssues.length === 0 && !report && (
      <Alert>
        <Info className="size-4" />
        <AlertTitle>{t(`crm:${entity}.bulk.excel.readyTitle`)}</AlertTitle>
        <AlertDescription>
          {t(`crm:${entity}.bulk.excel.readyDescription`, {
            valid: rowCount,
            invalid: structuralIssues.length,
          })}
          <WorkbookIssueList issues={structuralIssues} t={t} entity={entity} />
        </AlertDescription>
      </Alert>
    )}
    {report && (
      <Alert variant={report.failed > 0 ? 'destructive' : 'default'}>
        <Info className="size-4" />
        <AlertTitle>{t(`crm:${entity}.bulk.excel.resultTitle`)}</AlertTitle>
        <AlertDescription>
          <p>
            {t(`crm:${entity}.bulk.excel.resultDescription`, {
              succeeded: report.succeeded,
              failed: report.failed,
            })}
          </p>
          <WorkbookIssueList issues={report.issues} t={t} entity={entity} />
        </AlertDescription>
      </Alert>
    )}
  </>
);
