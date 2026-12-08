import { z } from 'zod';

async function gateway(path: string, payload: unknown): Promise<unknown> {
  const base = process.env.NEON_AI_GATEWAY_BASE_URL?.replace(/\/$/, '');
  const token = process.env.NEON_AI_GATEWAY_TOKEN;
  if (!base || !token) throw new Error('Neon AI Gateway is not configured');
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(280_000),
  });
  // Do not log the response body: it can contain private prompts or images.
  if (!response.ok) throw new Error(`Neon AI Gateway request failed (${response.status})`);
  return response.json();
}

const ChatOutput = z.object({ choices: z.array(z.object({ message: z.object({
  content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional(), image_url: z.object({ url: z.string() }).optional() }).loose()), z.null()]),
}) })) });
type Content = z.infer<typeof ChatOutput>['choices'][number]['message']['content'];
function textOf(content: Content): string {
  return typeof content === 'string' ? content : (content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n').trim();
}
async function complete(model: string, messages: unknown[]): Promise<Content> {
  const raw = await gateway('/v1/chat/completions', { model, messages, max_tokens: 4000 });
  return ChatOutput.parse(raw).choices[0]?.message.content ?? null;
}
export interface ImageRef { label: string; dataUrl: string }
export async function generateImage(prompt: string, refs: ImageRef[]): Promise<string> {
  const content = await complete(process.env.NEON_IMAGE_MODEL || 'gemini-3-1-flash-image', [{ role: 'user', content: [
    { type: 'text', text: prompt },
    ...refs.flatMap((ref) => [{ type: 'text', text: ref.label }, { type: 'image_url', image_url: { url: ref.dataUrl } }]),
  ] }]);
  const image = Array.isArray(content) ? content.find((c) => c.type === 'image_url')?.image_url?.url : undefined;
  if (!image || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) throw new Error('The image model returned no image');
  return image;
}
export async function askAboutImage(prompt: string, dataUrl: string): Promise<string> {
  return textOf(await complete(process.env.NEON_VISION_MODEL || 'claude-opus-5-5', [{ role: 'user', content: [
    { type: 'text', text: prompt }, { type: 'image_url', image_url: { url: dataUrl } },
  ] }]));
}
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export async function chat(messages: ChatMessage[]): Promise<string> {
  return textOf(await complete(process.env.NEON_STYLIST_MODEL || 'claude-opus-5-5', messages));
}
export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}
