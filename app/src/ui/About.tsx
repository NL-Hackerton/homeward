export function About({ close }: { close: () => void }) {
  return (
    <dialog class="about" ref={(el) => { if (el && !el.open) el.showModal(); }} onClose={close} aria-labelledby="about-title">
      <header><h2 id="about-title">About Homeward</h2><button type="button" onClick={(e) => e.currentTarget.closest("dialog")!.close()}>Close</button></header>
      <h3>What it does</h3>
      <p>A search manager decides where to send the first teams. The usual aid is a set of distance rings around the last seen point. Homeward keeps those published distances and learns, from where people were really found, which ground on each ring is more likely.</p>
      <h3>How well it works</h3>
      <p>On 226 real searches it had never seen, the typical person would have been found after 5.8 km² searched in Homeward's order, against 8.6 km² with distance rings. Rings were still the better map in 81 of them, so compare both.</p>
      <h3>What it does not do</h3>
      <p>It does not replace a trained search manager. Its terrain preferences come from 100 past searches in Arizona and were tested on 226 others, 204 in Yosemite, 21 in the north-eastern United States and one in Washington State. Only one of them was a search for a person with dementia. Elsewhere, and for groups with few cases, treat it as a starting point.</p>
      <h3>Privacy</h3>
      <p>Reports and messages are read on this device. The current search is kept in this browser until you start a new one or delete it. Map tiles for the area are downloaded, and the place name is sent to OpenStreetMap only when you press Find.</p>
      <h3>Data and software</h3>
      <ul>
        <li>Map data &copy; <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL), served by <a target="_blank" rel="noopener" href="https://openfreemap.org">OpenFreeMap</a> &copy; <a target="_blank" rel="noopener" href="https://openmaptiles.org">OpenMapTiles</a></li>
        <li>Terrain: <a target="_blank" rel="noopener" href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a> on AWS</li>
        <li>Training searches: <a target="_blank" rel="noopener" href="https://github.com/ctwardy/mapscore">MapScore</a> Arizona cases</li>
        <li>Practice searches: <a target="_blank" rel="noopener" href="https://doi.org/10.1038/s41598-022-09502-4">Hashimoto et al. 2022</a>, CC BY 4.0</li>
        <li>Distances: Koester 2008 in <a target="_blank" rel="noopener" href="http://geoinf.psu.edu/publications/2015_TransGIS_Search_Sava.pdf">Sava et al. 2015</a>; <a target="_blank" rel="noopener" href="https://usngi.org/wp-content/uploads/2023/06/Published_Land-SAR-Addendum-1118111.pdf">US Land SAR Addendum</a>; Koester 2020</li>
        <li>MapLibre GL JS (BSD-3-Clause), ONNX Runtime Web (MIT), Preact (MIT), Barlow typeface (OFL), multilingual-e5-small (MIT), fine-tuned</li>
      </ul>
    </dialog>
  );
}
