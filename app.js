const arrowArea = document.getElementById("arrow-area");
const arrowSvg = document.getElementById("arrow-svg");
const origin = document.getElementById("origin");
const arrowDirectionText = document.getElementById("arrow-direction");
const arrowEditToggle = document.getElementById("arrow-edit-toggle");
const arrowWidthInput = document.getElementById('arrow-width');
const arrowHeightInput = document.getElementById('arrow-height');
const projectNameInput = document.getElementById('project-name');
const saveProjectBtn = document.getElementById('save-project');
const loadProjectBtn = document.getElementById('load-project');
const savedProjectsSelect = document.getElementById('saved-projects');
const measurementListEl = document.getElementById('measurement-list');
const measurementVolumeTotalEl = document.getElementById('measurement-volume-total');
const measurementCompletedVolumeTotalEl = document.getElementById('measurement-completed-volume-total');
const measurementRemainingVolumeEl = document.getElementById('measurement-remaining-volume');

let arrowEditMode = false;

function formatVolume(value) {
  return `${value.toFixed(2)} m³`;
}

function getArrowDimensions() {
  const widthMm = parseFloat(arrowWidthInput?.value || 0) || 0;
  const heightMm = parseFloat(arrowHeightInput?.value || 0) || 0;
  return { widthMm, heightMm };
}

function calculateAutoVolume(mm) {
  const { widthMm, heightMm } = getArrowDimensions();
  if (mm <= 0 || widthMm <= 0 || heightMm <= 0) return 0;
  return (mm * widthMm * heightMm) / 1_000_000_000;
}

function updateArrowEditToggle() {
  if (!arrowEditToggle) return;
  arrowEditToggle.textContent = arrowEditMode ? '編集終了' : '編集中';
}

function toggleArrowEditMode() {
  arrowEditMode = !arrowEditMode;
  updateArrowEditToggle();
  if (origin) {
    origin.style.cursor = arrowEditMode ? 'not-allowed' : 'grab';
  }
  renderAllMeasurements();
  updateMeasurementCompletedTotal();
}

function determineDirection(dx, dy) {
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx > 0 ? "right" : "left";
  }
  return dy > 0 ? "down" : "up";
}

let isDragging = false;
let startX = 0;
let startY = 0;
let lastDirection = null;
let lastEnd = { x: 0, y: 0 };

// mm -> px scale (adjustable)
const MM_TO_PX = 0.2;

// display transform to fit all measurements inside view
let displayTransform = {
  minX: 0, minY: 0, pad: 40, scale: 1, extraLeft: 0, extraTop: 0, neededWidth: 0, neededHeight: 0
};

// user-controlled zoom
let userScale = 1;
const MIN_USER_SCALE = 0.2;
const MAX_USER_SCALE = 5;
const USER_SCALE_STEP = 1.2; // multiplier

// panning state (pixels)
let panOffset = { x: 0, y: 0 };
let isPanning = false;
let panStart = { x: 0, y: 0 };
let spaceDown = false;

function computeDisplayTransform() {
  const rect = arrowArea.getBoundingClientRect();
  if (!measurements || measurements.length === 0) {
    displayTransform = { minX: 0, minY: 0, pad: 40, scale: 1, extraLeft: 0, extraTop: 0, neededWidth: rect.width, neededHeight: rect.height };
    return displayTransform;
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const centerX = rect.width / 2;
  const centerY = rect.height / 2;

  measurements.forEach((m) => {
    const sX = (m.start && m.start.x) !== undefined ? m.start.x : centerX;
    const sY = (m.start && m.start.y) !== undefined ? m.start.y : centerY;
    const c = getEndFromStart(sX, sY, m.mm, m.direction);
    minX = Math.min(minX, sX, c.endX);
    minY = Math.min(minY, sY, c.endY);
    maxX = Math.max(maxX, sX, c.endX);
    maxY = Math.max(maxY, sY, c.endY);
  });

  // include a bit of padding
  const pad = 40;
  let neededWidth = Math.max(1, maxX - minX + pad * 2);
  let neededHeight = Math.max(1, maxY - minY + pad * 2);

  // compute scale (only shrink if needed)
  const baseScale = Math.min(1, rect.width / neededWidth, rect.height / neededHeight);
  const scale = Math.max(0.01, Math.min(MAX_USER_SCALE, baseScale * userScale));

  // center the fitted content inside the view
  const displayWidth = neededWidth * scale;
  const displayHeight = neededHeight * scale;
  const extraLeft = Math.max(0, (rect.width - displayWidth) / 2);
  const extraTop = Math.max(0, (rect.height - displayHeight) / 2);

  displayTransform = { minX, minY, pad, scale, extraLeft, extraTop, neededWidth, neededHeight };
  return displayTransform;
}

function originalToDisplay(origX, origY) {
  const t = displayTransform;
  const dx = (origX - t.minX + t.pad) * t.scale + t.extraLeft;
  const dy = (origY - t.minY + t.pad) * t.scale + t.extraTop;
  // apply user pan offset (in display pixels)
  return { x: dx + panOffset.x, y: dy + panOffset.y };
}

function displayToOriginal(dX, dY) {
  const t = displayTransform;
  // remove pan offset before converting
  const dx = dX - panOffset.x;
  const dy = dY - panOffset.y;
  const ox = ((dx - t.extraLeft) / t.scale) + t.minX - t.pad;
  const oy = ((dy - t.extraTop) / t.scale) + t.minY - t.pad;
  return { x: ox, y: oy };
}

function handleArrowDragMove(event) {
  if (!isDragging) return;

  const dx = event.clientX - startX;
  const dy = event.clientY - startY;
  const direction = determineDirection(dx, dy);
  lastDirection = direction;

  // compute end point for preview arrow (fixed preview length)
  const rect = arrowArea.getBoundingClientRect();
  const centerX = rect.width / 2;
  const centerY = rect.height / 2;
  const length = 90;
  let endX = centerX;
  let endY = centerY;

  switch (direction) {
    case "up":
      endY = centerY - length;
      break;
    case "down":
      endY = centerY + length;
      break;
    case "left":
      endX = centerX - length;
      break;
    case "right":
      endX = centerX + length;
      break;
  }

  lastEnd = { x: endX, y: endY };
  renderArrow(direction);
}

function handleArrowDragEnd(event) {
  if (!isDragging) return;
  isDragging = false;

  // show length input near the arrow head
  showLengthInput(lastEnd, lastDirection);
}

origin.addEventListener("pointerdown", (event) => {
  if (arrowEditMode) {
    return;
  }
  isDragging = true;
  startX = event.clientX;
  startY = event.clientY;
  origin.setPointerCapture(event.pointerId);
});

origin.addEventListener("pointermove", handleArrowDragMove);
origin.addEventListener("pointerup", handleArrowDragEnd);
arrowArea.addEventListener("pointermove", handleArrowDragMove);
arrowArea.addEventListener("pointerup", handleArrowDragEnd);

arrowArea.addEventListener("pointerleave", () => {
  if (!isDragging) return;
  isDragging = false;
  renderArrow(null);
  hideLengthInput();
});

// hide popup when clicking outside
document.addEventListener("pointerdown", (e) => {
  const popup = document.getElementById("length-popup");
  if (!popup) return;
  if (!popup.contains(e.target) && !origin.contains(e.target)) {
    hideLengthInput();
  }
});

function clearPointerArrow() {
  // remove only pointer-preview elements (keep measured lines)
  const els = arrowSvg.querySelectorAll('.pointer-arrow');
  els.forEach((el) => el.remove());
}

function renderArrow(direction) {
  // remove previous preview arrow elements only
  clearPointerArrow();

  if (!direction) {
    arrowDirectionText.textContent = "方向: -";
    return;
  }

  const rect = arrowArea.getBoundingClientRect();
  const centerX = rect.width / 2;
  const centerY = rect.height / 2;
  const length = 90;
  let endX = centerX;
  let endY = centerY;
  let arrowPath = "";

  switch (direction) {
    case "up":
      endY = centerY - length;
      arrowPath = `M ${centerX} ${centerY} L ${endX} ${endY}`;
      break;
    case "down":
      endY = centerY + length;
      arrowPath = `M ${centerX} ${centerY} L ${endX} ${endY}`;
      break;
    case "left":
      endX = centerX - length;
      arrowPath = `M ${centerX} ${centerY} L ${endX} ${endY}`;
      break;
    case "right":
      endX = centerX + length;
      arrowPath = `M ${centerX} ${centerY} L ${endX} ${endY}`;
      break;
  }

  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  line.classList.add('pointer-arrow');
  line.setAttribute("d", arrowPath);
  line.setAttribute("stroke", "#2563eb");
  line.setAttribute("stroke-width", "8");
  line.setAttribute("stroke-linecap", "round");
  arrowSvg.appendChild(line);

  const head = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
  head.classList.add('pointer-arrow');
  let points = "";

  switch (direction) {
    case "up":
      points = `${centerX - 10},${endY + 15} ${centerX + 10},${endY + 15} ${centerX},${endY - 6}`;
      break;
    case "down":
      points = `${centerX - 10},${endY - 15} ${centerX + 10},${endY - 15} ${centerX},${endY + 6}`;
      break;
    case "left":
      points = `${endX + 15},${centerY - 10} ${endX + 15},${centerY + 10} ${endX - 6},${centerY}`;
      break;
    case "right":
      points = `${endX - 15},${centerY - 10} ${endX - 15},${centerY + 10} ${endX + 6},${centerY}`;
      break;
  }

  head.setAttribute("points", points);
  head.setAttribute("fill", "#2563eb");
  arrowSvg.appendChild(head);
  arrowDirectionText.textContent = `方向: ${direction}`;
}

function showLengthInput(end, direction, startLocal) {
  hideLengthInput();
  if (!end || !direction) return;

  const popup = document.createElement('div');
  popup.id = 'length-popup';
  popup.style.position = 'absolute';
  popup.style.zIndex = 50;
  popup.style.background = '#ffffff';
  popup.style.border = '1px solid #cbd5e1';
  popup.style.padding = '8px';
  popup.style.borderRadius = '8px';
  popup.style.boxShadow = '0 6px 18px rgba(15,23,42,0.08)';

  const input = document.createElement('input');
  input.type = 'number';
  input.placeholder = '長さ (mm)';
  input.min = '0';
  input.style.width = '120px';
  input.id = 'length-mm-input';

  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.textContent = '適用';
  applyBtn.style.marginLeft = '8px';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.textContent = 'キャンセル';
  cancelBtn.style.marginLeft = '6px';

  const volumeLabel = document.createElement('label');
  volumeLabel.style.display = 'block';
  volumeLabel.style.marginTop = '8px';
  volumeLabel.textContent = '体積 (m³)';
  const volumeInput = document.createElement('input');
  volumeInput.type = 'number';
  volumeInput.min = '0';
  volumeInput.step = '0.001';
  volumeInput.style.width = '120px';
  volumeInput.value = calculateAutoVolume(parseFloat(input.value) || 0).toFixed(3);
  volumeInput.dataset.auto = 'true';
  volumeLabel.appendChild(volumeInput);

  popup.appendChild(input);
  popup.appendChild(volumeLabel);
  popup.appendChild(applyBtn);
  popup.appendChild(cancelBtn);

  function refreshAutoVolume() {
    if (volumeInput.dataset.auto === 'false') return;
    const mm = parseFloat(input.value) || 0;
    volumeInput.value = calculateAutoVolume(mm).toFixed(3);
  }

  const widthHeightHandler = () => {
    refreshAutoVolume();
  };

  input.addEventListener('input', refreshAutoVolume);
  arrowWidthInput?.addEventListener('input', widthHeightHandler);
  arrowHeightInput?.addEventListener('input', widthHeightHandler);
  popup._autoVolumeHandlers = { width: widthHeightHandler, height: widthHeightHandler };

  volumeInput.addEventListener('input', () => {
    volumeInput.dataset.auto = 'false';
  });

  // position relative to arrowArea
  popup.style.left = `${end.x - 70}px`;
  popup.style.top = `${end.y - 60}px`;

  arrowArea.appendChild(popup);
  input.focus();

  applyBtn.addEventListener('click', () => {
    const mm = parseFloat(input.value) || 0;
    const volume = parseFloat(volumeInput.value) || 0;
    if (mm <= 0) {
      alert('正の値を入力してください（mm）。');
      return;
    }
    if (startLocal) {
      // add measurement starting from provided startLocal
      const id = `m${Date.now()}${Math.floor(Math.random() * 1000)}`;
      measurements.forEach((m) => { m.isLatest = false; });
      const obj = { id, mm, direction, volume, start: { x: startLocal.x, y: startLocal.y }, isLatest: true, isSelected: false };
      measurements.push(obj);
      renderAllMeasurements();
      renderMeasurementList();
      attachSvgHandlers();
    } else {
      drawMeasuredLine(mm, direction, volume);
    }
    hideLengthInput();
  });

  cancelBtn.addEventListener('click', () => {
    hideLengthInput();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      applyBtn.click();
    }
    if (e.key === 'Escape') {
      hideLengthInput();
    }
  });
}

function hideLengthInput() {
  const existing = document.getElementById('length-popup');
  if (existing) existing.remove();
}

const measurements = [];

function getEndFrom(mm, direction) {
  const rect = arrowArea.getBoundingClientRect();
  const centerX = rect.width / 2;
  const centerY = rect.height / 2;
  const pxLen = mm * MM_TO_PX;
  let endX = centerX;
  let endY = centerY;

  switch (direction) {
    case 'up':
      endY = centerY - pxLen;
      break;
    case 'down':
      endY = centerY + pxLen;
      break;
    case 'left':
      endX = centerX - pxLen;
      break;
    case 'right':
      endX = centerX + pxLen;
      break;
  }
  return { centerX, centerY, endX, endY };
}

// version that accepts arbitrary start
function getEndFromStart(startX, startY, mm, direction) {
  const pxLen = mm * MM_TO_PX;
  let endX = startX;
  let endY = startY;
  switch (direction) {
    case 'up':
      endY = startY - pxLen;
      break;
    case 'down':
      endY = startY + pxLen;
      break;
    case 'left':
      endX = startX - pxLen;
      break;
    case 'right':
      endX = startX + pxLen;
      break;
  }
  return { startX, startY, endX, endY };
}

function renderMeasurementList() {
  measurementListEl.innerHTML = '';
  if (measurements.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'まだ測定がありません。';
    measurementListEl.appendChild(empty);
    updateMeasurementVolumeTotal();
    updateMeasurementCompletedTotal();
    return;
  }

  measurements.forEach((m) => {
    const item = document.createElement('div');
    item.className = 'measurement-item';
    const info = document.createElement('div');
    info.className = 'info';
    const volumeText = m.volume !== undefined && m.volume > 0 ? ` — ${m.volume.toFixed(3)} m³` : '';
    info.textContent = `${m.mm} mm — ${m.direction}${volumeText}`;

    const controls = document.createElement('div');
    const editBtn = document.createElement('button');
    editBtn.className = 'btn-edit';
    editBtn.textContent = '編集';
    editBtn.addEventListener('click', () => showEditPopup(m.id));

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-delete';
    delBtn.textContent = '削除';
    delBtn.addEventListener('click', () => deleteMeasurement(m.id));

    controls.appendChild(editBtn);
    controls.appendChild(delBtn);
    item.appendChild(info);
    item.appendChild(controls);
    measurementListEl.appendChild(item);
  });
  updateMeasurementVolumeTotal();
  updateMeasurementCompletedTotal();
}

function updateMeasurementVolumeTotal() {
  if (!measurementVolumeTotalEl) return;
  const total = measurements.reduce((sum, m) => sum + (parseFloat(m.volume) || 0), 0);
  measurementVolumeTotalEl.textContent = `${total.toFixed(3)} m³`;
  // update remaining after total changes too
  if (!measurementCompletedVolumeTotalEl) return;
  const completed = measurements.reduce((sum, m) => {
    return sum + ((arrowEditMode && m.isSelected) ? (parseFloat(m.volume) || 0) : 0);
  }, 0);
  updateMeasurementRemainingTotal(completed);
}

function updateMeasurementCompletedTotal() {
  if (!measurementCompletedVolumeTotalEl) return;
  const total = measurements.reduce((sum, m) => {
    return sum + ((arrowEditMode && m.isSelected) ? (parseFloat(m.volume) || 0) : 0);
  }, 0);
  measurementCompletedVolumeTotalEl.textContent = `${total.toFixed(3)} m³`;
  updateMeasurementRemainingTotal(total);
}

function updateMeasurementRemainingTotal(completed) {
  if (!measurementRemainingVolumeEl) return;
  const totalVolume = measurements.reduce((sum, m) => sum + (parseFloat(m.volume) || 0), 0);
  const remaining = Math.max(totalVolume - completed, 0);
  measurementRemainingVolumeEl.textContent = `${remaining.toFixed(3)} m³`;
}

const PROJECT_STORAGE_KEY = 'concretePlacementProjects';

function getSavedProjects() {
  const raw = localStorage.getItem(PROJECT_STORAGE_KEY);
  try {
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

function saveProjects(projects) {
  localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(projects));
}

function updateSavedProjectList() {
  if (!savedProjectsSelect) return;
  const projects = getSavedProjects();
  const names = Object.keys(projects).sort();
  savedProjectsSelect.innerHTML = '';
  if (names.length === 0) {
    const option = document.createElement('option');
    option.textContent = '保存された現場はありません';
    option.disabled = true;
    savedProjectsSelect.appendChild(option);
    return;
  }
  names.forEach((name) => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = `${name} (${new Date(projects[name].updatedAt).toLocaleString()})`;
    savedProjectsSelect.appendChild(option);
  });
}

function saveCurrentProject() {
  if (!projectNameInput) return;
  const name = projectNameInput.value.trim();
  if (!name) {
    alert('現場名を入力してください。');
    return;
  }
  const projects = getSavedProjects();
  const ok = projects[name] ? confirm(`「${name}」は既に保存されています。上書きしますか？`) : true;
  if (!ok) return;
  projects[name] = {
    name,
    updatedAt: new Date().toISOString(),
    arrowWidth: parseFloat(arrowWidthInput?.value) || 0,
    arrowHeight: parseFloat(arrowHeightInput?.value) || 0,
    measurements: measurements.map((m) => ({
      id: m.id,
      mm: m.mm,
      direction: m.direction,
      volume: m.volume,
      start: m.start,
      isLatest: m.isLatest,
      isSelected: m.isSelected,
    })),
  };
  saveProjects(projects);
  updateSavedProjectList();
  alert(`「${name}」を保存しました。`);
}

function loadSelectedProject() {
  if (!savedProjectsSelect) return;
  const name = savedProjectsSelect.value;
  if (!name) {
    alert('読み込む現場を選択してください。');
    return;
  }
  const projects = getSavedProjects();
  const project = projects[name];
  if (!project) {
    alert('選択された現場が見つかりません。');
    updateSavedProjectList();
    return;
  }
  measurements.length = 0;
  project.measurements.forEach((m) => measurements.push({ ...m }));
  if (arrowWidthInput) arrowWidthInput.value = project.arrowWidth || '';
  if (arrowHeightInput) arrowHeightInput.value = project.arrowHeight || '';
  renderAllMeasurements();
  renderMeasurementList();
  updateMeasurementVolumeTotal();
  updateMeasurementCompletedTotal();
  if (projectNameInput) projectNameInput.value = name;
}

function deleteSelectedProject() {
  if (!savedProjectsSelect) return;
  const name = savedProjectsSelect.value;
  if (!name) return;
  const projects = getSavedProjects();
  if (!projects[name]) return;
  const ok = confirm(`「${name}」を削除しますか？`);
  if (!ok) return;
  delete projects[name];
  saveProjects(projects);
  updateSavedProjectList();
}

function addMeasurementObj(obj) {
  // demote previous latest (if any) to prev color
  measurements.forEach((m) => { m.isLatest = false; });
  obj.isLatest = true;
  measurements.push(obj);
  renderAllMeasurements();
  renderMeasurementList();
  attachSvgHandlers();
}

function updateMeasurementObj(id, newMm, newDirection, newVolume) {
  const m = measurements.find((x) => x.id === id);
  if (!m) return;
  m.mm = newMm;
  m.direction = newDirection;
  if (newVolume !== undefined) {
    m.volume = newVolume;
  }
  // re-render all measurements so display transform is recalculated
  renderAllMeasurements();
  renderMeasurementList();
  attachSvgHandlers();
}

function deleteMeasurement(id) {
  const idx = measurements.findIndex((x) => x.id === id);
  if (idx >= 0) measurements.splice(idx, 1);
  renderAllMeasurements();
  renderMeasurementList();
  attachSvgHandlers();
}

function clearMeasurementsSvg() {
  const els = arrowSvg.querySelectorAll('[data-measure-id]');
  els.forEach((el) => el.remove());
}

function drawMeasurementObj(m) {
  // draw line, text, and end-handle for measurement object m
  const rect = arrowArea.getBoundingClientRect();
  const startX = (m.start && m.start.x) !== undefined ? m.start.x : (rect.width / 2);
  const startY = (m.start && m.start.y) !== undefined ? m.start.y : (rect.height / 2);
  const coords = getEndFromStart(startX, startY, m.mm, m.direction);

  // map to display coords
  const sDisp = originalToDisplay(coords.startX, coords.startY);
  const eDisp = originalToDisplay(coords.endX, coords.endY);

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.classList.add(m.isLatest ? 'measured' : 'measured-prev');
  path.setAttribute('d', `M ${sDisp.x} ${sDisp.y} L ${eDisp.x} ${eDisp.y}`);
  let strokeColor = m.isLatest ? '#ef4444' : '#000000';
  let strokeWidth = m.isLatest ? '6' : '4';
  if (arrowEditMode) {
    strokeColor = m.isSelected ? '#ef4444' : '#2563eb';
    strokeWidth = '6';
  }
  path.setAttribute('stroke', strokeColor);
  path.setAttribute('stroke-width', strokeWidth);
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('data-measure-id', m.id);
  arrowSvg.appendChild(path);

  // note: measurement length label removed per user request

  // end handle circle (display coords)
  const handle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  handle.setAttribute('cx', eDisp.x);
  handle.setAttribute('cy', eDisp.y);
  handle.setAttribute('r', 8);
  handle.setAttribute('fill', '#2563eb');
  handle.setAttribute('stroke', '#fff');
  handle.setAttribute('stroke-width', '2');
  handle.setAttribute('data-measure-id', m.id);
  handle.setAttribute('class', 'measure-end-handle');
  arrowSvg.appendChild(handle);
}

function renderAllMeasurements() {
  // recompute display transform so all measurements fit
  computeDisplayTransform();
  // update origin position: if there is at least one measurement, place origin at first measurement's start
  updateOriginPosition();
  // clear previous measurement svg elements but keep pointer previews
  const prevPointer = arrowSvg.querySelectorAll('.pointer-arrow');
  clearMeasurementsSvg();
  // draw measurements mapped to display coords
  measurements.forEach((m) => drawMeasurementObj(m));
  attachSvgHandlers();
}

function updateOriginPosition() {
  const rect = arrowArea.getBoundingClientRect();
  if (!origin) return;
  if (measurements.length > 0) {
    const m0 = measurements[0];
    const origX = (m0.start && m0.start.x) !== undefined ? m0.start.x : rect.width / 2;
    const origY = (m0.start && m0.start.y) !== undefined ? m0.start.y : rect.height / 2;
    const disp = originalToDisplay(origX, origY);
    origin.style.left = `${disp.x - origin.offsetWidth / 2}px`;
    origin.style.top = `${disp.y - origin.offsetHeight / 2}px`;
  } else {
    origin.style.left = `${rect.width / 2 - origin.offsetWidth / 2}px`;
    origin.style.top = `${rect.height / 2 - origin.offsetHeight / 2}px`;
  }
}

function attachSvgHandlers() {
  const els = arrowSvg.querySelectorAll("path[data-measure-id]");
  els.forEach((el) => {
    const id = el.getAttribute('data-measure-id');
    el.style.cursor = 'pointer';
    el.onclick = (e) => {
      e.stopPropagation();
      if (arrowEditMode) {
        const m = measurements.find((x) => x.id === id);
        if (!m) return;
        m.isSelected = !m.isSelected;
        renderAllMeasurements();
        updateMeasurementCompletedTotal();
        return;
      }
      showEditPopup(id, e.clientX, e.clientY);
    };
  });
}

// dragging from an end handle to create new measurement starting at that end
let extending = null; // { id, startLocal: {x,y}, pointerId }

arrowSvg.addEventListener('pointerdown', (e) => {
  if (arrowEditMode) {
    return;
  }
  const target = e.target;
  if (target && target.classList && target.classList.contains('measure-end-handle')) {
    const id = target.getAttribute('data-measure-id');
    const m = measurements.find((x) => x.id === id);
    if (!m) return;
    const rect = arrowArea.getBoundingClientRect();
    // compute original end coordinates for this measurement
    const origStartX = (m.start && m.start.x) !== undefined ? m.start.x : (rect.width / 2);
    const origStartY = (m.start && m.start.y) !== undefined ? m.start.y : (rect.height / 2);
    const origCoords = getEndFromStart(origStartX, origStartY, m.mm, m.direction);
    const startLocal = { x: origCoords.endX, y: origCoords.endY };
    extending = { id, startLocal, pointerId: e.pointerId };
    target.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
});

arrowSvg.addEventListener('pointermove', (e) => {
  if (!extending) return;
  // compute dx/dy in screen coords relative to displayed start
  const rect = arrowArea.getBoundingClientRect();
  const startDisp = originalToDisplay(extending.startLocal.x, extending.startLocal.y);
  const dx = e.clientX - (rect.left + startDisp.x);
  const dy = e.clientY - (rect.top + startDisp.y);
  const direction = determineDirection(dx, dy);
  // render preview arrow from startLocal (display coords)
  clearPointerArrow();
  const startX = startDisp.x;
  const startY = startDisp.y;
  const length = 90;
  let endX = startX;
  let endY = startY;
  switch (direction) {
    case 'up': endY = startY - length; break;
    case 'down': endY = startY + length; break;
    case 'left': endX = startX - length; break;
    case 'right': endX = startX + length; break;
  }
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  line.classList.add('pointer-arrow');
  line.setAttribute('d', `M ${startX} ${startY} L ${endX} ${endY}`);
  line.setAttribute('stroke', '#2563eb');
  line.setAttribute('stroke-width', '6');
  line.setAttribute('stroke-linecap', 'round');
  arrowSvg.appendChild(line);
  const head = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  head.classList.add('pointer-arrow');
  let points = '';
  switch (direction) {
    case 'up': points = `${startX-8},${endY+12} ${startX+8},${endY+12} ${startX},${endY-5}`; break;
    case 'down': points = `${startX-8},${endY-12} ${startX+8},${endY-12} ${startX},${endY+5}`; break;
    case 'left': points = `${endX+12},${startY-8} ${endX+12},${startY+8} ${endX-5},${startY}`; break;
    case 'right': points = `${endX-12},${startY-8} ${endX-12},${startY+8} ${endX+5},${startY}`; break;
  }
  head.setAttribute('points', points);
  head.setAttribute('fill', '#2563eb');
  arrowSvg.appendChild(head);
});

arrowSvg.addEventListener('pointerup', (e) => {
  if (!extending) return;
  const rect = arrowArea.getBoundingClientRect();
  const startDisp = originalToDisplay(extending.startLocal.x, extending.startLocal.y);
  const dx = e.clientX - (rect.left + startDisp.x);
  const dy = e.clientY - (rect.top + startDisp.y);
  const direction = determineDirection(dx, dy);
  // compute preview end in original coords then map to display for popup
  const pxLen = 90; // preview px length
  let endDispX = startDisp.x; let endDispY = startDisp.y;
  switch(direction){
    case 'up': endDispY = startDisp.y - pxLen; break;
    case 'down': endDispY = startDisp.y + pxLen; break;
    case 'left': endDispX = startDisp.x - pxLen; break;
    case 'right': endDispX = startDisp.x + pxLen; break;
  }
  clearPointerArrow();
  // show length input near displayed end; pass original startLocal so new measurement stores original coords
  showLengthInput({ x: endDispX, y: endDispY }, direction, extending.startLocal);
  extending = null;
});

function showEditPopup(id, clientX, clientY) {
  const m = measurements.find((x) => x.id === id);
  if (!m) return;
  hideLengthInput();
  const popup = document.createElement('div');
  popup.id = 'length-popup';
  popup.style.position = 'absolute';
  popup.style.zIndex = 50;
  popup.style.background = '#ffffff';
  popup.style.border = '1px solid #cbd5e1';
  popup.style.padding = '8px';
  popup.style.borderRadius = '8px';
  popup.style.boxShadow = '0 6px 18px rgba(15,23,42,0.08)';

  const label1 = document.createElement('label');
  label1.style.display = 'block';
  label1.style.marginBottom = '6px';
  label1.textContent = '長さ (mm)';
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '0';
  input.style.width = '120px';
  input.id = 'length-mm-input';
  input.value = m.mm;
  label1.appendChild(input);

  const label2 = document.createElement('label');
  label2.style.display = 'block';
  label2.style.marginBottom = '6px';
  label2.textContent = '体積 (m³)';
  const volumeInput = document.createElement('input');
  volumeInput.type = 'number';
  volumeInput.min = '0';
  volumeInput.step = '0.001';
  volumeInput.style.width = '120px';
  volumeInput.id = 'volume-m3-input';
  volumeInput.value = m.volume !== undefined && m.volume > 0 ? m.volume.toFixed(3) : calculateAutoVolume(m.mm).toFixed(3);
  volumeInput.dataset.auto = m.volume === undefined || m.volume === 0 ? 'true' : 'false';
  label2.appendChild(volumeInput);

  const dirSel = document.createElement('select');
  ['up', 'down', 'left', 'right'].forEach((d) => {
    const o = document.createElement('option');
    o.value = d;
    o.textContent = d;
    if (d === m.direction) o.selected = true;
    dirSel.appendChild(o);
  });

  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.textContent = '更新';
  applyBtn.style.marginLeft = '8px';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.textContent = 'キャンセル';
  cancelBtn.style.marginLeft = '6px';

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.textContent = '削除';
  deleteBtn.style.marginLeft = '6px';
  deleteBtn.style.background = '#ef4444';
  deleteBtn.style.color = '#ffffff';

  popup.appendChild(label1);
  popup.appendChild(label2);
  popup.appendChild(dirSel);
  popup.appendChild(applyBtn);
  popup.appendChild(cancelBtn);
  popup.appendChild(deleteBtn);

  const refreshAutoVolume = () => {
    if (volumeInput.dataset.auto === 'false') return;
    const mmValue = parseFloat(input.value) || 0;
    volumeInput.value = calculateAutoVolume(mmValue).toFixed(3);
  };

  const onEditMmChange = () => {
    refreshAutoVolume();
  };

  input.addEventListener('input', onEditMmChange);
  const onEditDimensionChange = () => {
    refreshAutoVolume();
  };
  arrowWidthInput?.addEventListener('input', onEditDimensionChange);
  arrowHeightInput?.addEventListener('input', onEditDimensionChange);

  volumeInput.addEventListener('input', () => {
    volumeInput.dataset.auto = 'false';
  });

  // position popup near click location
  const rect = arrowArea.getBoundingClientRect();
  popup.style.left = `${Math.min(rect.width - 240, Math.max(8, clientX - rect.left - 120))}px`;
  popup.style.top = `${Math.min(rect.height - 160, Math.max(8, clientY - rect.top - 80))}px`;

  arrowArea.appendChild(popup);
  input.focus();

  applyBtn.addEventListener('click', () => {
    const mm = parseFloat(input.value) || 0;
    const volume = parseFloat(volumeInput.value) || 0;
    const dir = dirSel.value;
    if (mm <= 0) {
      alert('正の値を入力してください（mm）。');
      return;
    }
    updateMeasurementObj(id, mm, dir, volume);
    hideLengthInput();
  });

  cancelBtn.addEventListener('click', () => {
    hideLengthInput();
  });

  deleteBtn.addEventListener('click', () => {
    const ok = confirm('この測定を削除しますか？');
    if (!ok) return;
    deleteMeasurement(id);
    hideLengthInput();
  });
}

// initial render
renderMeasurementList();

function drawMeasuredLine(mm, direction, volume = 0) {
  // create measurement object starting from center
  const id = `m${Date.now()}${Math.floor(Math.random() * 1000)}`;
  measurements.forEach((m) => { m.isLatest = false; });
  const rect = arrowArea.getBoundingClientRect();
  const centerX = rect.width / 2;
  const centerY = rect.height / 2;
  const obj = { id, mm, direction, volume, start: { x: centerX, y: centerY }, isLatest: true, isSelected: false };
  measurements.push(obj);
  renderAllMeasurements();
  renderMeasurementList();
  attachSvgHandlers();
}

if (arrowEditToggle) {
  arrowEditToggle.addEventListener('click', toggleArrowEditMode);
}
if (saveProjectBtn) {
  saveProjectBtn.addEventListener('click', saveCurrentProject);
}
if (loadProjectBtn) {
  loadProjectBtn.addEventListener('click', loadSelectedProject);
}
if (savedProjectsSelect) {
  savedProjectsSelect.addEventListener('change', () => {
    if (projectNameInput && savedProjectsSelect.value) {
      projectNameInput.value = savedProjectsSelect.value;
    }
  });
}

renderMeasurementList();
updateMeasurementVolumeTotal();
updateMeasurementCompletedTotal();
updateSavedProjectList();

// Zoom controls wiring
const zoomInBtn = document.getElementById('zoom-in');
const zoomOutBtn = document.getElementById('zoom-out');
const zoomResetBtn = document.getElementById('zoom-reset');
const zoomLevelEl = document.getElementById('zoom-level');

function updateZoomUI() {
  if (zoomLevelEl) zoomLevelEl.textContent = `${Math.round(userScale * 100)}%`;
}

function setUserScale(newScale) {
  userScale = Math.max(MIN_USER_SCALE, Math.min(MAX_USER_SCALE, newScale));
  renderAllMeasurements();
  updateZoomUI();
}

function zoomIn() { setUserScale(userScale * USER_SCALE_STEP); }
function zoomOut() { setUserScale(userScale / USER_SCALE_STEP); }
function resetZoom() { setUserScale(1); }

if (zoomInBtn) zoomInBtn.addEventListener('click', (e) => { e.preventDefault(); zoomIn(); });
if (zoomOutBtn) zoomOutBtn.addEventListener('click', (e) => { e.preventDefault(); zoomOut(); });
if (zoomResetBtn) zoomResetBtn.addEventListener('click', (e) => { e.preventDefault(); resetZoom(); });

// wheel + Ctrl to zoom
if (arrowArea) {
  arrowArea.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return; // require Ctrl to avoid interfering with scroll
    e.preventDefault();
    if (e.deltaY < 0) {
      zoomIn();
    } else {
      zoomOut();
    }
  }, { passive: false });
}

updateZoomUI();

// Pan buttons wiring
const panUpBtn = document.getElementById('pan-up');
const panDownBtn = document.getElementById('pan-down');
const panLeftBtn = document.getElementById('pan-left');
const panRightBtn = document.getElementById('pan-right');
const panCenterBtn = document.getElementById('pan-center');

const PAN_STEP_PX = 80; // pixels per click

function panBy(dx, dy) {
  panOffset.x += dx;
  panOffset.y += dy;
  renderAllMeasurements();
}

// inverted directions: pressing right should move view left, up should move view down, etc.
if (panUpBtn) panUpBtn.addEventListener('click', (e) => { e.preventDefault(); panBy(0, PAN_STEP_PX); });
if (panDownBtn) panDownBtn.addEventListener('click', (e) => { e.preventDefault(); panBy(0, -PAN_STEP_PX); });
if (panLeftBtn) panLeftBtn.addEventListener('click', (e) => { e.preventDefault(); panBy(PAN_STEP_PX, 0); });
if (panRightBtn) panRightBtn.addEventListener('click', (e) => { e.preventDefault(); panBy(-PAN_STEP_PX, 0); });
if (panCenterBtn) panCenterBtn.addEventListener('click', (e) => { e.preventDefault(); panOffset = { x: 0, y: 0 }; renderAllMeasurements(); });

// Panning handlers: middle-button drag OR Space + left-button drag
if (arrowArea) {
  arrowArea.addEventListener('pointerdown', (e) => {
    // do not start panning if interacting with origin or handles
    if (e.target && (e.target === origin || e.target.closest && e.target.closest('.measure-end-handle'))) return;
    const isMiddle = e.button === 1;
    const isSpaceLeft = spaceDown && e.button === 0;
    if (isMiddle || isSpaceLeft) {
      isPanning = true;
      panStart = { x: e.clientX, y: e.clientY };
      try { arrowArea.setPointerCapture(e.pointerId); } catch (err) {}
      arrowArea.style.cursor = 'grabbing';
      e.preventDefault();
    }
  });

  arrowArea.addEventListener('pointermove', (e) => {
    if (!isPanning) return;
    const dx = e.clientX - panStart.x;
    const dy = e.clientY - panStart.y;
    panOffset.x += dx;
    panOffset.y += dy;
    panStart.x = e.clientX;
    panStart.y = e.clientY;
    renderAllMeasurements();
  });

  arrowArea.addEventListener('pointerup', (e) => {
    if (!isPanning) return;
    isPanning = false;
    try { arrowArea.releasePointerCapture(e.pointerId); } catch (err) {}
    arrowArea.style.cursor = '';
  });

  arrowArea.addEventListener('pointercancel', (e) => {
    if (!isPanning) return;
    isPanning = false;
    arrowArea.style.cursor = '';
  });

  // keyboard handlers for Space key to enable pan mode
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !spaceDown) {
      spaceDown = true;
      arrowArea.style.cursor = 'grab';
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spaceDown = false;
      if (!isPanning) arrowArea.style.cursor = '';
    }
  });
}
