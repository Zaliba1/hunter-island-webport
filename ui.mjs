export function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}
export function button(text, fn, className) {
  const result = el('button',text,className);
  result.type = 'button';
  result.onclick = fn;
  return result;
}
export function action(v,text,command,primary=false) {
  return button(text,() => v.act(command),primary ? 'primary' : undefined);
}
export async function picture(assets,file,alt='',cls,sheet) {
  const art = await assets.artwork(file,sheet);
  if (!art) return null;
  const img = el('img',null,cls);
  img.src=art.url;img.alt=alt;img.draggable=false;
  return img;
}
export function section(title) {
  const panel = el('section',null,'command-panel');
  if (title) panel.append(el('h2',title));
  return panel;
}
export function select(items) {
  const list = el('select');
  for (const [value,name] of items) {
    const option = el('option',name);
    option.value = value;list.append(option);
  }
  return list;
}
