const CHROME_LABEL =
  /^(\s*)(Add to|Remove from|Añadir a|Quitar de|Afegeix a|Suprimeix de) Chrome(\s*)$/;
const LABEL_ATTRIBUTES = ['aria-label', 'title'];
const SHOW_TEXT = 4;

export function toAwesomeBLabel(text: string): string | undefined {
  return CHROME_LABEL.test(text) ? text.replace(CHROME_LABEL, '$1$2 AwesomeB$3') : undefined;
}

function rewriteText(node: Node) {
  const label = toAwesomeBLabel(node.nodeValue ?? '');
  if (label !== undefined) node.nodeValue = label;
}

function rewriteAttributes(element: Element) {
  for (const name of LABEL_ATTRIBUTES) {
    const label = toAwesomeBLabel(element.getAttribute(name) ?? '');
    if (label !== undefined) element.setAttribute(name, label);
  }
}

export function rewriteChromeLabels(root: Node) {
  if (root.nodeType === root.TEXT_NODE) {
    rewriteText(root);
    return;
  }
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, SHOW_TEXT);
  while (walker.nextNode()) rewriteText(walker.currentNode);
  if (root.nodeType === root.ELEMENT_NODE) rewriteAttributes(root as Element);
  const selector = LABEL_ATTRIBUTES.map((name) => `[${name}]`).join(',');
  (root as ParentNode).querySelectorAll?.(selector).forEach(rewriteAttributes);
}

export function watchChromeLabels(doc: Document): MutationObserver {
  const observer = new doc.defaultView!.MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'childList') record.addedNodes.forEach(rewriteChromeLabels);
      else if (record.type === 'characterData') rewriteText(record.target);
      else rewriteAttributes(record.target as Element);
    }
  });
  observer.observe(doc, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: LABEL_ATTRIBUTES,
  });
  rewriteChromeLabels(doc);
  return observer;
}
