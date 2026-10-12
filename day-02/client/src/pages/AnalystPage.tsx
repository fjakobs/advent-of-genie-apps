import { useEffect, useRef, useState } from 'react';
import {
  useGenieChat,
  GenieChatMessageList,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  Button,
  Textarea,
  Alert,
  AlertDescription,
  Separator,
} from '@databricks/appkit-ui/react';
import { Sparkles, ShieldCheck, User, Info, MessageCircleQuestion, Send } from 'lucide-react';
import { SectionHeading } from '../components/primitives';

const EXAMPLE_QUESTIONS = [
  'Which neighborhood has the slowest average deliveries?',
  'Where are we spending the most on deliveries?',
  'What hour of the night has the most gift deliveries?',
  'Which drop-off ZIP code received the most deliveries?',
  'What is the average sleigh distance for Brooklyn departures?',
];

interface WhoAmI {
  email: string | null;
  user: string | null;
}

export function AnalystPage() {
  const [me, setMe] = useState<WhoAmI | null>(null);
  const [input, setInput] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { messages, status, sendMessage, error } = useGenieChat({ alias: 'default' });
  const busy = status === 'streaming' || status === 'loading-history' || status === 'loading-older';

  useEffect(() => {
    fetch('/api/whoami')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: WhoAmI | null) => setMe(d))
      .catch(() => setMe(null));
  }, []);

  const signedInLabel = me?.email ?? me?.user ?? 'Signed in';

  const submit = () => {
    const q = input.trim();
    if (!q || busy) return;
    sendMessage(q);
    setInput('');
  };

  const fillSample = (q: string) => {
    setInput(q);
    const el = textareaRef.current;
    if (el) {
      el.focus();
      // place caret at end
      requestAnimationFrame(() => el.setSelectionRange(q.length, q.length));
    }
  };

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Ask Santa's Analyst"
        title="Talk to the delivery data"
        description="Ask questions about the Christmas Eve operation in plain English. Santa's Analyst, powered by Databricks Genie, writes the SQL and answers from the live delivery data."
        icon={<Sparkles className="h-4 w-4" />}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 min-w-0">
          <Card className="min-w-0">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Santa&apos;s Analyst</CardTitle>
                <Badge variant="secondary" className="inline-flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5" />
                  {signedInLabel}
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col" style={{ height: 560 }}>
                <div className="flex-1 min-h-0 rounded-lg border border-border bg-accent/20">
                  {messages.length === 0 && !busy ? (
                    <div className="flex h-full items-center justify-center p-6 text-center">
                      <p className="text-sm text-muted-foreground max-w-xs">
                        Ask a question below, or tap one of the suggested questions to drop it into the box.
                      </p>
                    </div>
                  ) : (
                    <GenieChatMessageList messages={messages} status={status} className="h-full" />
                  )}
                </div>

                {status === 'error' && (
                  <Alert variant="destructive" className="mt-3">
                    <Info className="h-4 w-4" />
                    <AlertDescription>{error ?? 'Genie hit a snag — rephrase your question and try again.'}</AlertDescription>
                  </Alert>
                )}

                <div className="mt-3 flex items-end gap-2">
                  <Textarea
                    ref={textareaRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        submit();
                      }
                    }}
                    placeholder="Ask about deliveries, costs, neighborhoods, timing…"
                    className="min-h-[52px] max-h-40 resize-none"
                    aria-label="Ask Santa's Analyst a question"
                  />
                  <Button onClick={submit} disabled={busy || !input.trim()} className="h-[52px] shrink-0">
                    <Send className="h-4 w-4" />
                    {busy ? 'Working…' : 'Send'}
                  </Button>
                </div>

                <p className="mt-2 text-xs text-muted-foreground">
                  AI-generated from the delivery data via Databricks Genie — expand the generated SQL on each answer and
                  verify before trusting results.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="inline-flex items-center gap-2 text-base">
                <MessageCircleQuestion className="h-4 w-4 text-secondary" />
                Try asking
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2">
                {EXAMPLE_QUESTIONS.map((q) => (
                  <li key={q}>
                    <button
                      type="button"
                      onClick={() => fillSample(q)}
                      className="w-full rounded-md border border-border bg-accent/40 px-3 py-2 text-left text-sm text-foreground transition-colors hover:border-secondary hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      “{q}”
                    </button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="inline-flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-secondary" />
                How answers are produced
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>
                Questions run against the Genie space over{' '}
                <span className="aog-mono text-foreground">samples.nyctaxi.trips</span> on behalf of the signed-in user,
                through the app&apos;s governed Genie access. You only ever see data your access permits.
              </p>
              <Separator />
              <p>
                Genie maps taxi fields to the delivery story: trips are deliveries, fares are costs, distances are
                sleigh miles, and ZIP codes are elf territories.
              </p>
            </CardContent>
          </Card>

          <Alert>
            <Info className="h-4 w-4" />
            <AlertDescription>
              This operation is a simulation built from historical NYC taxi data — treat answers as analysis of that
              dataset, not a live Christmas Eve feed.
            </AlertDescription>
          </Alert>
        </div>
      </div>
    </div>
  );
}
