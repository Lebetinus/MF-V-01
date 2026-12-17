// Geniş tabloların yatay kaydırma çubuğu: tarayıcının kendi çubuğu tablonun en altında durur ve uzun tabloda ekranda
// görünmez. Burada tablonun altına, ekranın altına yapışan (position: sticky) ikinci bir çubuk konur ve tabloyla eşlenir;
// tablonun kendi çubuğu gizlenir. Tablo kutuya sığıyorsa hiçbir çubuk görünmez. Görünüm: globals.css .stickyScroll
export function setupStickyScroll(container: HTMLElement): () => void {
  // Kaydıran öğe tablo araçlarının kutusu ya da onu saran kutudur (ör. .lpTableWrap).
  const scroller = [container, container.parentElement].find((el) => el && /auto|scroll/.test(getComputedStyle(el).overflowX));
  if (!scroller) return () => {};

  const bar = document.createElement("div");
  const inner = document.createElement("div");
  bar.className = "stickyScroll";
  bar.hidden = true;
  bar.tabIndex = -1;
  bar.setAttribute("aria-hidden", "true");
  bar.appendChild(inner);
  scroller.after(bar);

  const fromBar = () => { if (scroller.scrollLeft !== bar.scrollLeft) scroller.scrollLeft = bar.scrollLeft; };
  const fromTable = () => { if (bar.scrollLeft !== scroller.scrollLeft) bar.scrollLeft = scroller.scrollLeft; };
  bar.addEventListener("scroll", fromBar);
  scroller.addEventListener("scroll", fromTable);

  const update = () => {
    const overflow = scroller.scrollWidth - scroller.clientWidth;
    bar.hidden = overflow <= 1;
    scroller.toggleAttribute("data-sticky-scroll", overflow > 1);
    if (overflow <= 1) return;
    inner.style.width = `${bar.clientWidth + overflow}px`;
    fromTable();
  };

  const sizes = new ResizeObserver(update);
  const watchTables = () => container.querySelectorAll("table").forEach((table) => sizes.observe(table));
  sizes.observe(scroller);
  watchTables();
  const content = new MutationObserver(() => { watchTables(); update(); });
  content.observe(container, { childList: true, subtree: true });
  // Tablo ekranda değilken çubuğu da görünmez (aynı sayfadaki iki tablonun çubukları üst üste binmesin).
  const visible = new IntersectionObserver(([entry]) => { bar.style.visibility = entry.isIntersecting ? "" : "hidden"; });
  visible.observe(scroller);

  return () => {
    sizes.disconnect();
    content.disconnect();
    visible.disconnect();
    bar.removeEventListener("scroll", fromBar);
    scroller.removeEventListener("scroll", fromTable);
    scroller.removeAttribute("data-sticky-scroll");
    bar.remove();
  };
}
