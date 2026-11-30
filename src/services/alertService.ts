import Swal from 'sweetalert2';
import { Language } from '../phase0/blueprintData';

export async function confirmDelete(
  onDelete: () => Promise<void>,
  lang: Language = 'lo',
): Promise<boolean> {
  const result = await Swal.fire({
    title: lang === 'lo' ? 'ຢືນຢັນການລຶບ?' : 'Confirm deletion?',
    text: lang === 'lo' ? 'ກະລຸນາກວດສອບກ່ອນດຳເນີນການ' : 'Please review carefully before proceeding.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: lang === 'lo' ? 'ຢືນຢັນລຶບ' : 'Confirm Delete',
    cancelButtonText: lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel',
    confirmButtonColor: '#DC2626',
    focusCancel: true,
    showLoaderOnConfirm: true,
    preConfirm: async () => {
      try {
        await onDelete();
        return true;
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດດຳເນີນການໄດ້'
              : 'Unable to complete action';
        Swal.showValidationMessage(msg);
        return false;
      }
    },
    allowOutsideClick: () => !Swal.isLoading(),
  });

  if (result.isConfirmed) {
    await Swal.fire({
      icon: 'success',
      title: lang === 'lo' ? 'ດຳເນີນການສຳເລັດ' : 'Action completed',
      timer: 1600,
      showConfirmButton: false,
    });
    return true;
  }
  return false;
}

export async function confirmWorkflowAction(params: {
  lang: Language;
  titleLo: string;
  titleEn: string;
  textLo: string;
  textEn: string;
  confirmLo: string;
  confirmEn: string;
  confirmColor?: string;
  requireReason?: boolean;
  onConfirm: (reason?: string) => Promise<void>;
}): Promise<boolean> {
  const { lang, requireReason } = params;
  const result = await Swal.fire({
    title: lang === 'lo' ? params.titleLo : params.titleEn,
    text: lang === 'lo' ? params.textLo : params.textEn,
    icon: requireReason ? 'warning' : 'question',
    input: requireReason ? 'textarea' : undefined,
    inputPlaceholder:
      lang === 'lo' ? 'ລະບຸເຫດຜົນ (ບັງຄັບໃສ່)...' : 'Enter mandatory reason...',
    showCancelButton: true,
    confirmButtonText: lang === 'lo' ? params.confirmLo : params.confirmEn,
    cancelButtonText: lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel',
    confirmButtonColor: params.confirmColor ?? '#12365B',
    focusCancel: Boolean(requireReason),
    showLoaderOnConfirm: true,
    preConfirm: async (inputValue) => {
      const reason = typeof inputValue === 'string' ? inputValue.trim() : undefined;
      if (requireReason && (!reason || reason.length < 3)) {
        Swal.showValidationMessage(
          lang === 'lo'
            ? 'ກະລຸນາລະບຸເຫດຜົນຢ່າງໜ້ອຍ 3 ຕົວອັກສອນ'
            : 'Please provide a reason of at least 3 characters.',
        );
        return false;
      }
      try {
        await params.onConfirm(reason);
        return true;
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : lang === 'lo'
              ? 'ບໍ່ສາມາດດຳເນີນການໄດ້'
              : 'Unable to complete action';
        Swal.showValidationMessage(msg);
        return false;
      }
    },
    allowOutsideClick: () => !Swal.isLoading(),
  });

  if (result.isConfirmed) {
    await Swal.fire({
      icon: 'success',
      title: lang === 'lo' ? 'ດຳເນີນການສຳເລັດ' : 'Action completed',
      timer: 1500,
      showConfirmButton: false,
    });
    return true;
  }
  return false;
}

export async function alertSuccess(titleLo: string, titleEn: string, lang: Language = 'lo') {
  await Swal.fire({
    icon: 'success',
    title: lang === 'lo' ? titleLo : titleEn,
    timer: 1600,
    showConfirmButton: false,
  });
}

export async function alertError(message: string, lang: Language = 'lo') {
  await Swal.fire({
    icon: 'error',
    title: lang === 'lo' ? 'ເກີດຂໍ້ຜິດພາດ' : 'Action Failed',
    text: message,
    confirmButtonColor: '#12365B',
  });
}

export async function confirmAction(params: {
  titleLo: string;
  titleEn: string;
  textLo: string;
  textEn: string;
  confirmLo: string;
  confirmEn: string;
  lang: Language;
  destructive?: boolean;
}): Promise<boolean> {
  const result = await Swal.fire({
    title: params.lang === 'lo' ? params.titleLo : params.titleEn,
    text: params.lang === 'lo' ? params.textLo : params.textEn,
    icon: params.destructive ? 'warning' : 'question',
    showCancelButton: true,
    confirmButtonText: params.lang === 'lo' ? params.confirmLo : params.confirmEn,
    cancelButtonText: params.lang === 'lo' ? 'ຍົກເລີກ' : 'Cancel',
    confirmButtonColor: params.destructive ? '#DC2626' : '#12365B',
    focusCancel: Boolean(params.destructive),
  });
  return Boolean(result.isConfirmed);
}

