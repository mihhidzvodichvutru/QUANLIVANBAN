const STATUS_CONFIG = {
  'Đã lưu trữ': {
    className: 'bg-[#F0FDF4] text-[#166534] border-green-200',
    pulseDot: false,
  },
  'Chờ hậu kiểm': {
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    pulseDot: false,
  },
  'Đang chờ OCR': {
    className: 'bg-stone-100 text-stone-700 border-stone-300',
    pulseDot: false,
  },
  'Đang xử lý': {
    className: 'bg-blue-50 text-blue-800 border-blue-200',
    pulseDot: true,
  },
  Lỗi: {
    className: 'bg-red-50 text-[#991B1B] border-red-200',
    pulseDot: false,
  },
};

export default function StatusBadge({ status }) {
  const label = status || 'Không xác định';
  const config = STATUS_CONFIG[label] || {
    className: 'bg-stone-100 text-stone-700 border-stone-300',
    pulseDot: false,
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 border rounded-[2px] whitespace-nowrap ${config.className}`}
    >
      {config.pulseDot && (
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse shrink-0"
        />
      )}
      <span>{label}</span>
    </span>
  );
}