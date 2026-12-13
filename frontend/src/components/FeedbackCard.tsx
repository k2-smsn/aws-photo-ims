import { useState } from "react";
import { Form } from "./form.tsx";
import { api } from "../api/client.ts";
import { useSubmit } from "../lib/useSubmit.ts";
import { Button, Card, ErrorAlert, Field, Select, TextArea } from "./ui.tsx";

// Once a job is completed the customer rates it once; afterwards the card shows what they sent.
export function FeedbackCard({
  transactionId,
  feedback,
  onSent,
}: {
  transactionId: number;
  feedback: { Rating: number; Comment: string | null } | null;
  onSent: () => Promise<void>;
}) {
  const [rating, setRating] = useState("5");
  const [comment, setComment] = useState("");
  const action = useSubmit();

  if (feedback) {
    return (
      <Card>
        <h2 className="mb-2 text-lg font-semibold">Your feedback</h2>
        <p>{"★".repeat(feedback.Rating) + "☆".repeat(5 - feedback.Rating)}</p>
        {feedback.Comment && <p className="text-sm text-snow-700">{feedback.Comment}</p>}
      </Card>
    );
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const body = { rating: Number(rating), comment: comment || null };
    if (await action.run(() => api.post(`/transactions/${transactionId}/feedback`, body))) await onSent();
  }

  return (
    <Card>
      <Form error={action.error} onSubmit={send} className="space-y-3">
        <h2 className="text-lg font-semibold">How did we do?</h2>
        <ErrorAlert error={action.error} />
        <Field label="Rating">
          <Select name="rating" value={rating} onChange={(e) => setRating(e.target.value)}>
            {[5, 4, 3, 2, 1].map((value) => (
              <option key={value} value={value}>
                {value} {value === 1 ? "star" : "stars"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Comment (optional)">
          <TextArea
            name="comment"
            rows={3}
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={action.pending}>
          Send feedback
        </Button>
      </Form>
    </Card>
  );
}
