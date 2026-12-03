export const FOYER_CODE_PATTERN = /^[A-Za-z0-9]{6,12}$/;

export type MessageSegment =
  | { type: "text"; text: string }
  | { type: "invite"; code: string };

// Splits a chat message so the code of a foyer invite ("Use code: ABC123") can be rendered as a link
export function parseFoyerInvite(body: string): MessageSegment[] {
  const match = /^(Join my foyer! Use code: )([A-Za-z0-9]{6,12})$/.exec(body);
  if (!match) return [{ type: "text", text: body }];

  return [
    { type: "text", text: match[1]! },
    { type: "invite", code: match[2]! },
  ];
}
