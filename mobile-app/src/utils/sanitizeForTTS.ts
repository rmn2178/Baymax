/**
 * Strip markdown formatting and emoji for clean TTS output.
 * Prevents TTS from reading aloud asterisks, pound signs, pipe chars, etc.
 */
export function sanitizeForTTS(text: string): string {
  return (
    text
      // Code blocks → spoken label
      .replace(/```[\s\S]*?```/g, " code block ")
      // Inline code → just the text
      .replace(/`([^`]+)`/g, "$1")
      // Bold / italic (** __ * _)
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/_([^_]+)_/g, "$1")
      // Heading markers
      .replace(/^#{1,6}\s*/gm, "")
      // Unordered list markers
      .replace(/^\s*[-*+]\s+/gm, "")
      // Ordered list markers
      .replace(/^\s*\d+\.\s+/gm, "")
      // Table pipes and dashes
      .replace(/\|/g, ", ")
      .replace(/[-]{3,}/g, "")
      // Links [text](url) → text
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      // Images ![alt](url) → alt
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
      // Emoji (common Unicode ranges)
      .replace(
        /[\u{1F600}-\u{1F9FF}]|[\u{2600}-\u{27BF}]|[\u{FE00}-\u{FE0F}]|[\u{1F000}-\u{1FFFF}]|[\u{200D}]|[\u{20E3}]|[\u{E0020}-\u{E007F}]/gu,
        "",
      )
      // Paragraph breaks → pause
      .replace(/\n{2,}/g, ". ")
      // Single newlines → space
      .replace(/\n/g, " ")
      // Collapse multiple spaces
      .replace(/\s{2,}/g, " ")
      .trim()
  );
}
