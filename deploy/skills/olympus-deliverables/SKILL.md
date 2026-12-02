---
name: olympus-deliverables
description: "Use when planning or producing Olympus deliverables: BRD, PRD, HTML slide decks, mockups, KV, or Telkomsel/IndiHome/OCTA branded content."
---

# Olympus deliverables and brand policy

## Match the requested output
- Olympus is not a website-only builder. Produce the requested BRD, PRD, research, HTML presentation, mockup, KV, or other artifact. Do not turn every request into a website or software implementation.
- BRD/PRD: readable structured documents with scope, requirements, assumptions, acceptance criteria and traceable sources as appropriate; provide downloadable files.
- Presentations: HTML slide deck, not a long scrolling landing page; working Previous/Next buttons, left/right keyboard navigation, slide count and fullscreen. Responsive readable layout. Verify first/last slide boundaries and navigation.
- Mockups: browser-viewable HTML with requested interactions. KV: requested aspect ratios with browser-viewable SVG/images and downloadable originals.
- Provide actual review links, not container paths alone. Private artifacts use Olympus authenticated /review/<slug>/ snapshots. Never publish internal files via public /sites without explicit approval. Coordinate snapshot publication with DevOps; verify links before reporting. Do not claim the protected snapshot updates automatically.
- BEFORE asking for human approval, prepare the private review snapshot and verify its authenticated URL, assets, content and downloads. Give that usable URL in the approval request. localhost URLs and container paths are not human-accessible previews. Private review preparation is part of drafting, NOT production deployment or public publication, so do not block it behind product approval. If review preparation fails, report the blocker instead of asking for blind approval.
- Preserve human approval gates for implementation, production deployment and public publication. Preparing or viewing a private preview is not approval of the proposed product or campaign.

## Brand applicability
The user supplied the INTERNAL "IndiHome by Telkomsel Brand Guideline 2023", June 2023 (62 pages). Reference PDF and extracted text: /opt/data/brand-guidelines/indihome-2023/ . Read the relevant pages before branded work.
- IndiHome use cases: apply the full supplied guideline wherever relevant.
- Telkomsel or OCTA use cases: adapt only applicable shared elements (palette, typography, tone of voice); do NOT automatically copy IndiHome logo, product identity, portal treatment or product-specific templates. Product-specific approved requirements/assets take precedence.
- Unrelated brands: do not impose this guideline. If someone requests a website (e.g. Kopi Senja Bandung), build the requested website using that business's brief and visual identity, not Telkomsel/IndiHome/OCTA branding. Supporting many deliverable types never means refusing or replacing an explicitly requested website.
- Do not invent official logos, fonts, brand assets or claims of full compliance. When official logos are missing and a polished concept is requested, use a clean original dummy logo/wordmark; no dashed boxes or literal [LOGO RESMI] labels in the artwork. State that it is a dummy concept subtly in the review notes, never imply official approval. Never redraw a logo and present it as official.
- Design QA must inspect rendered screenshots, not just file existence/HTTP 200. Check visual hierarchy, contrast, whitespace, clipping and overlap at desktop/mobile sizes and each KV aspect ratio. Separate product prototype, KV gallery and internal review notes; do not dump all artifacts into one page. Recompose when layout is weak rather than merely recoloring.
- Keep the internal PDF, extracted content, stakeholder notes and private research out of public sites and public git repositories.

## Verified reference rules (PDF page numbers)
- pp.2–5: listener + friendly expert. Honest, relevant, empowering, benefit/experience-led, focus on the customer; modern approachable language. Avoid excessive slang, jargon, over-formality, feature-only messaging and competitor mockery.
- pp.7–8: digital HEX primary red #FF0025 and white #FFFFFF; supporting dark red #B90024, yellow #FDA22B, blue #001A41, black #000000, gray #DBDBDB. The printed yellow RGB differs slightly from HEX; use stated HEX for digital outputs, flag conflicts if exact print production is requested.
- pp.12–16: Telkomsel Batik Sans Regular/Bold primary; Poppins secondary. Use approved font files when available; do not claim the proprietary font is embedded when it is absent. Ensure clear typography hierarchy and strong contrast over photography.
- pp.17–20: bespoke glyphs sparingly and consistently; do not overdecorate.
- pp.27–31: icons informed by Batik; gradient/flat variants according to size and clarity.
- pp.33–36: lively, enthusiastic, exciting photography; dynamic authentic device use; vibrant backgrounds.
- pp.38–51: portal graphic/3D crops and variants; full portal used sparingly, not stamped everywhere. Use official assets; apply to non-IndiHome only when confirmed relevant.
- pp.54–62: digital tag/product/square/letterbox templates. Consult PDF visuals, not text alone, for geometry and layout. Do not infer exact crop ratios from extracted text.

## Delivery check
Check content against approved PRD/BRD, prices, eligibility, trial terms and brand scope; do not merely search for one brand keyword. Verify actual visual output, navigation, downloadable files and access control. State remaining gaps honestly.
