'use strict';

// Representative work functions in electronvolts.
const METALS = {
  cesium:   { name: 'Cesium',   phi: 2.14 },
  sodium:   { name: 'Sodium',   phi: 2.28 },
  calcium:  { name: 'Calcium',  phi: 2.87 },
  zinc:     { name: 'Zinc',     phi: 4.31 },
  copper:   { name: 'Copper',   phi: 4.70 },
  platinum: { name: 'Platinum', phi: 5.65 }
};

const HC_EV_NM = 1239.841984;
const defaults = { metal: 'sodium', wavelength: 400, intensity: 55, voltage: 0 };
const state = { ...defaults, running: true, photons: [], electrons: [], lastTime: performance.now(), photonAccumulator: 0 };

const $ = id => document.getElementById(id);
const ui = {
  metal: $('metalSelect'), wavelength: $('wavelengthSlider'), intensity: $('intensitySlider'), voltage: $('voltageSlider'),
  wavelengthOut: $('wavelengthOutput'), intensityOut: $('intensityOutput'), voltageOut: $('voltageOutput'),
  workBadge: $('workFunctionBadge'), photonEnergy: $('photonEnergy'), workFunction: $('workFunction'),
  kineticEnergy: $('kineticEnergy'), threshold: $('thresholdWavelength'), stopping: $('stoppingVoltage'),
  current: $('currentValue'), meter: $('meterText'), equation: $('energyEquation'), workBar: $('workBar'),
  kineticBar: $('kineticBar'), status: $('statusPill'), banner: $('explanationBanner'), principle: $('principleText'),
  photonLayer: $('photonLayer'), electronLayer: $('electronLayer'), lampBulb: $('lampBulb'), field: $('fieldArrows'),
  cathodeLabel: $('cathodeMetalLabel'), playButton: $('playButton'), playIcon: $('playIcon'), playLabel: $('playLabel'), reset: $('resetButton')
};

function model() {
  const metal = METALS[ui.metal.value];
  const wavelength = Number(ui.wavelength.value);
  const intensity = Number(ui.intensity.value) / 100;
  const voltage = Number(ui.voltage.value);
  const photonEnergy = HC_EV_NM / wavelength;
  const maxKE = Math.max(0, photonEnergy - metal.phi);
  const emits = photonEnergy >= metal.phi;
  const stoppingVoltage = maxKE; // An energy in eV corresponds numerically to volts for one electron.
  // Idealized monoenergetic photocurrent: intensity sets saturation current; retarding voltage removes it at Vs.
  const transmission = !emits ? 0 : stoppingVoltage <= 1e-9 ? 0 : Math.max(0, 1 - voltage / stoppingVoltage);
  return { metal, wavelength, intensity, voltage, photonEnergy, maxKE, emits, stoppingVoltage, current: intensity * transmission, threshold: HC_EV_NM / metal.phi };
}

function wavelengthColor(nm) {
  if (nm < 380) return '#a467ff';
  if (nm > 750) return '#ff5c48';
  let r = 0, g = 0, b = 0;
  if (nm < 440) { r = -(nm - 440) / 60; b = 1; }
  else if (nm < 490) { g = (nm - 440) / 50; b = 1; }
  else if (nm < 510) { g = 1; b = -(nm - 510) / 20; }
  else if (nm < 580) { r = (nm - 510) / 70; g = 1; }
  else if (nm < 645) { r = 1; g = -(nm - 645) / 65; }
  else r = 1;
  return `rgb(${Math.round(r*255)},${Math.round(g*255)},${Math.round(b*255)})`;
}

function setSliderFill(slider) {
  const percent = (slider.value - slider.min) / (slider.max - slider.min) * 100;
  slider.style.setProperty('--fill', `${percent}%`);
}

function updateUI() {
  const m = model();
  [ui.wavelength, ui.intensity, ui.voltage].forEach(setSliderFill);
  ui.wavelengthOut.value = `${m.wavelength.toFixed(0)} nm`;
  ui.intensityOut.value = `${Math.round(m.intensity * 100)}%`;
  ui.voltageOut.value = `${m.voltage.toFixed(2)} V`;
  ui.workBadge.textContent = `${m.metal.phi.toFixed(2)} eV`;
  ui.photonEnergy.textContent = m.photonEnergy.toFixed(2);
  ui.workFunction.textContent = m.metal.phi.toFixed(2);
  ui.kineticEnergy.textContent = m.maxKE.toFixed(2);
  ui.threshold.textContent = m.threshold.toFixed(0);
  ui.stopping.textContent = m.stoppingVoltage.toFixed(2);
  ui.current.textContent = m.current.toFixed(2);
  ui.meter.textContent = m.current.toFixed(2);
  ui.cathodeLabel.textContent = m.metal.name.toUpperCase();
  ui.equation.textContent = `${m.photonEnergy.toFixed(2)} = ${m.metal.phi.toFixed(2)} + ${m.maxKE.toFixed(2)} eV`;
  const workFraction = Math.min(100, m.metal.phi / m.photonEnergy * 100);
  ui.workBar.style.width = `${workFraction}%`;
  ui.kineticBar.style.width = `${m.emits ? 100 - workFraction : 0}%`;
  const color = wavelengthColor(m.wavelength);
  ui.lampBulb.setAttribute('fill', color);
  ui.lampBulb.setAttribute('opacity', String(.32 + .68 * m.intensity));
  ui.field.setAttribute('opacity', String(Math.min(.9, m.voltage / 2)));

  if (!m.emits) {
    setStatus('blocked', 'Below threshold');
    setBanner('blocked', '×', 'No photoelectrons are emitted', `Each photon has ${m.photonEnergy.toFixed(2)} eV, less than the ${m.metal.phi.toFixed(2)} eV work function.`);
    ui.principle.textContent = 'Below threshold, increasing intensity sends more low-energy photons but still cannot eject electrons.';
  } else if (m.voltage >= m.stoppingVoltage) {
    setStatus('stopped', 'Current stopped');
    setBanner('warning', '!', 'The retarding voltage stops the current', `Applied voltage (${m.voltage.toFixed(2)} V) is at least the stopping voltage (${m.stoppingVoltage.toFixed(2)} V).`);
    ui.principle.textContent = 'At the stopping voltage, even the most energetic photoelectrons fail to reach the anode, so current falls to zero.';
  } else if (m.intensity === 0) {
    setStatus('stopped', 'Light off');
    setBanner('warning', '!', 'The lamp intensity is zero', 'Photon energy is sufficient, but no photons arrive to eject electrons.');
    ui.principle.textContent = 'Intensity controls photon arrival rate and therefore electron count, but it does not change photon or electron energy.';
  } else {
    setStatus('', 'Photoemission active');
    setBanner('success', '✓', 'Photoelectrons are reaching the anode', 'Photon energy exceeds the work function and the retarding voltage.');
    ui.principle.textContent = 'Increasing intensity sends more photons per second, increasing current without changing the energy of each electron.';
  }
}

function setStatus(kind, text) {
  ui.status.className = `status-pill ${kind || 'emitting'}`;
  ui.status.innerHTML = `<span></span>${text}`;
}

function setBanner(kind, symbol, title, detail) {
  ui.banner.className = `explanation-banner ${kind}`;
  ui.banner.innerHTML = `<span class="banner-symbol">${symbol}</span><div><strong>${title}</strong><p>${detail}</p></div>`;
}

function svgCircle(className, radius, color) {
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('class', className); circle.setAttribute('r', radius); circle.setAttribute('fill', color);
  return circle;
}

function spawnPhoton(m) {
  const node = svgCircle('photon', 5, wavelengthColor(m.wavelength));
  ui.photonLayer.appendChild(node);
  state.photons.push({ node, x: 150, y: 155 + Math.random() * 100, speed: 250 + m.photonEnergy * 18, m });
}

function spawnElectron(photon) {
  const m = model();
  if (!m.emits) return;
  const node = svgCircle('electron', 5.5, '#63e9ff');
  ui.electronLayer.appendChild(node);
  // Each electron samples a kinetic energy up to Kmax; faster particles arc less visibly.
  const energyFraction = Math.random();
  const ke = m.maxKE * energyFraction;
  const y = Math.max(125, Math.min(285, photon.y + (Math.random() - .5) * 28));
  state.electrons.push({ node, x: 258, y, originY: y, age: 0, ke, phase: Math.random() * Math.PI * 2 });
}

function removeParticle(collection, index) {
  collection[index].node.remove(); collection.splice(index, 1);
}

function animate(now) {
  const dt = Math.min(.04, (now - state.lastTime) / 1000);
  state.lastTime = now;
  const m = model();
  if (state.running) {
    const rate = m.intensity * 11;
    state.photonAccumulator += dt * rate;
    while (state.photonAccumulator >= 1) { spawnPhoton(m); state.photonAccumulator -= 1; }

    for (let i = state.photons.length - 1; i >= 0; i--) {
      const p = state.photons[i]; p.x += p.speed * dt;
      p.node.setAttribute('cx', p.x); p.node.setAttribute('cy', p.y);
      if (p.x >= 225) { spawnElectron(p); removeParticle(state.photons, i); }
    }
    for (let i = state.electrons.length - 1; i >= 0; i--) {
      const e = state.electrons[i]; e.age += dt;
      // Net available energy determines whether the electron advances or turns back.
      const surplus = e.ke - m.voltage;
      const direction = surplus > 0 ? 1 : -1;
      const speed = 85 + Math.sqrt(Math.max(.02, Math.abs(surplus))) * 115;
      e.x += direction * speed * dt;
      e.y = e.originY + Math.sin(e.age * 8 + e.phase) * 5;
      e.node.setAttribute('cx', e.x); e.node.setAttribute('cy', e.y);
      if (e.x >= 596 || e.x <= 250 || e.age > 5) removeParticle(state.electrons, i);
    }
  }
  requestAnimationFrame(animate);
}

function clearParticles() {
  [...state.photons, ...state.electrons].forEach(p => p.node.remove());
  state.photons = []; state.electrons = []; state.photonAccumulator = 0;
}

function reset() {
  ui.metal.value = defaults.metal; ui.wavelength.value = defaults.wavelength;
  ui.intensity.value = defaults.intensity; ui.voltage.value = defaults.voltage;
  state.running = true; ui.playIcon.textContent = 'Ⅱ'; ui.playLabel.textContent = 'Pause';
  clearParticles(); updateUI();
}

[ui.metal, ui.wavelength, ui.intensity, ui.voltage].forEach(control => control.addEventListener('input', updateUI));
ui.metal.addEventListener('change', clearParticles);
ui.playButton.addEventListener('click', () => {
  state.running = !state.running; ui.playIcon.textContent = state.running ? 'Ⅱ' : '▶'; ui.playLabel.textContent = state.running ? 'Pause' : 'Play';
});
ui.reset.addEventListener('click', reset);

updateUI();
requestAnimationFrame(animate);
