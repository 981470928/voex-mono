// Milkdown 会清理 <use> 引用，直接将项目 sprite 中的图形放入控件。
export function editorIcon(name: string, size = 16): string {
  const sprite = document.getElementById('__svg__icons__dom__');
  if (!(sprite instanceof SVGSVGElement)) return '';
  const symbol = sprite.getElementById(`icon-${name}`);
  if (!(symbol instanceof SVGSymbolElement)) return '';

  const viewBox = symbol.getAttribute('viewBox') ?? '0 0 16 16';
  const fill = symbol.getAttribute('fill') ?? 'currentColor';
  return `<svg width="${size}" height="${size}" viewBox="${viewBox}" aria-hidden="true" focusable="false"><g fill="${fill}">${symbol.innerHTML}</g></svg>`;
}
