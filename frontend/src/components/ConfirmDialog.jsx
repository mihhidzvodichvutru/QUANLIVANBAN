import Modal from './Modal';

export default function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  detail,
  confirmLabel = 'Xác nhận xóa',
  cancelLabel = 'Hủy',
  loading = false,
  errorMessage = '',
}) {
  return (
    <Modal isOpen={isOpen} onClose={loading ? () => {} : onClose} title={title} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-sm text-stone-700 leading-relaxed">{message}</p>

        {detail && (
          <div className="px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-[2px] text-sm text-stone-800">
            {detail}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-[2px] text-xs font-medium text-[#991B1B]"
          >
            {errorMessage}
          </div>
        )}

        <div className="pt-3 border-t border-stone-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="h-9 px-4 bg-[#991B1B] hover:bg-red-900 text-white text-sm font-medium rounded-[2px] border border-[#991B1B] transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}