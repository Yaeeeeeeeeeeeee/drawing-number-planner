import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export function useSuccessFeedback() {
  const [feedback, setFeedback] = useState<{text: string; sequence: number} | null>(null);
  const setMessage = (text: string) => setFeedback(previous =>
    text ? { text, sequence: (previous?.sequence ?? 0) + 1 } : null);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  return { feedback, setMessage };
}

export function SuccessFeedback({ feedback, dismiss }: {
  feedback: ReturnType<typeof useSuccessFeedback>['feedback'];
  dismiss(): void;
}) {
  if (!feedback) return null;
  return <p key={feedback.sequence} className="success-banner transient-success" role="status">
    <strong>{feedback.text}</strong>
    <button type="button" aria-label="关闭成功提示" onClick={dismiss}><X size={16} aria-hidden="true"/></button>
  </p>;
}
