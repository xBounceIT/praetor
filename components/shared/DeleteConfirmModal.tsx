import { RotateCcw, TriangleAlert } from 'lucide-react';
import type React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import Modal from './Modal';
import { ModalBody, ModalContent, ModalFooter, ModalHeader, ModalTitle } from './ModalLayout';

interface DeleteConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  isDeleting?: boolean;
  restoreLabel?: string;
  /**
   * Stacking order for the underlying Modal. Defaults to the Modal's own
   * default (60). Raise it when the confirmation must sit above another open
   * modal (e.g. deleting a line item from within a document edit form).
   */
  zIndex?: number;
}

const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  isDeleting = false,
  restoreLabel,
  zIndex,
}) => {
  const { t } = useTranslation('common');
  const Icon = restoreLabel ? RotateCcw : TriangleAlert;
  return (
    <Modal isOpen={isOpen} onClose={onClose} ariaLabel={null} zIndex={zIndex}>
      {() => (
        <ModalContent size="sm">
          <ModalHeader className="justify-center text-center">
            <div className="space-y-3">
              <div
                className={`size-12 rounded-full flex items-center justify-center mx-auto ${restoreLabel ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive'}`}
              >
                <Icon aria-hidden="true" className="size-5" />
              </div>
              <ModalTitle className="justify-center">{title}</ModalTitle>
            </div>
          </ModalHeader>
          {description && (
            <ModalBody className="text-center text-sm text-muted-foreground leading-relaxed">
              {description}
            </ModalBody>
          )}
          <ModalFooter className="grid grid-cols-2 sm:flex">
            <Button type="button" variant="outline" onClick={onClose} disabled={isDeleting}>
              {t('buttons.noGoBack')}
            </Button>
            <Button
              type="button"
              variant={restoreLabel ? 'default' : 'destructive'}
              onClick={onConfirm}
              disabled={isDeleting}
            >
              {isDeleting ? t('buttons.saving') : (restoreLabel ?? t('buttons.yesDelete'))}
            </Button>
          </ModalFooter>
        </ModalContent>
      )}
    </Modal>
  );
};

export default DeleteConfirmModal;
