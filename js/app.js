const API_BASE = "https://durian-iot-backend.onrender.com/api/v1";
const SUPABASE_URL = "https://hlqvfbtqsuudxbglelmu.supabase.co/rest/v1";
const SUPABASE_PUBLISHABLE_KEY =
  "sb_publishable_XT7dINKtu55kmI4ZJgynqg_DWCKBaKS";

let chart = null;
let isSystemInitialized = false;
let clockInterval = null;
let sensorInterval = null;
let nodeHistoryCache = {}; // Lưu bộ nhớ đệm 10 bản ghi gần nhất theo từng node_id

function safeSetInnerText(elementId, textValue) {
  const el = document.getElementById(elementId);
  if (el) el.innerText = textValue;
}

// ==========================================
// 1. AUTH & QUẢN LÝ PHIÊN ĐĂNG NHẬP / ĐĂNG XUẤT
// ==========================================
function checkAuthSession() {
  const token = localStorage.getItem("access_token");
  const fullName =
    localStorage.getItem("full_name") || localStorage.getItem("username");

  const loginScreen = document.getElementById("login-screen");
  const dashboardScreen = document.getElementById("dashboard-screen");

  if (token) {
    if (loginScreen) loginScreen.classList.add("hidden");
    if (dashboardScreen) dashboardScreen.classList.remove("hidden");
    safeSetInnerText("user-display-name", fullName || "Admin");

    if (!isSystemInitialized) {
      initDashboardSystem();
      isSystemInitialized = true;
    }

    setTimeout(() => {
      if (window.map) {
        window.map.invalidateSize();
      }
    }, 300);
  } else {
    // ĐĂNG XUẤT NGAY LẬP TỨC: HIỆN MÀN HÌNH LOGIN, ẨN DASHBOARD & DỪNG INTERVAL
    if (loginScreen) loginScreen.classList.remove("hidden");
    if (dashboardScreen) dashboardScreen.classList.add("hidden");
    isSystemInitialized = false;

    if (clockInterval) {
      clearInterval(clockInterval);
      clockInterval = null;
    }
    if (sensorInterval) {
      clearInterval(sensorInterval);
      sensorInterval = null;
    }
  }
}

async function handleLogin() {
  const uInputEl = document.getElementById("login-username");
  const pInputEl = document.getElementById("login-password");
  const errorEl = document.getElementById("login-error-msg");
  const submitBtn = document.getElementById("login-submit-btn");

  if (!uInputEl || !pInputEl) return;
  const uInput = uInputEl.value.trim();
  const pInput = pInputEl.value.trim();

  if (errorEl) errorEl.classList.add("hidden");
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerText = "ĐANG XÁC THỰC...";
  }

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: uInput, password: pInput }),
    });

    const data = await res.json();
    if (res.ok) {
      localStorage.setItem("access_token", data.access_token);
      localStorage.setItem("username", data.username);
      localStorage.setItem("full_name", data.full_name || data.username);
      uInputEl.value = "";
      pInputEl.value = "";
      checkAuthSession();
    } else {
      if (errorEl) {
        errorEl.innerText =
          data.detail || "Tài khoản hoặc mật khẩu không đúng!";
        errorEl.classList.remove("hidden");
      }
    }
  } catch (e) {
    if (errorEl) {
      errorEl.innerText = "Lỗi kết nối tới Server Backend!";
      errorEl.classList.remove("hidden");
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<i class="fa-solid fa-right-to-bracket"></i><span>ĐĂNG NHẬP HỆ THỐNG</span>`;
    }
  }
}

function handleLogout() {
  localStorage.removeItem("access_token");
  localStorage.removeItem("username");
  localStorage.removeItem("full_name");
  checkAuthSession();
}

// ==========================================
// 2. KHỞI TẠO DASHBOARD SYSTEM
// ==========================================
function initDashboardSystem() {
  initChart();
  if (typeof initLeafletMap === "function") {
    initLeafletMap();
  }

  if (clockInterval) clearInterval(clockInterval);
  clockInterval = setInterval(updateRealtimeClock, 1000);
  updateRealtimeClock();

  if (sensorInterval) clearInterval(sensorInterval);
  sensorInterval = setInterval(() => fetchSensorData(10), 5000);
}

function updateRealtimeClock() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString("vi-VN", { hour12: false });
  const dateStr = now.toLocaleDateString("vi-VN");
  safeSetInnerText("realtime-clock", `${timeStr} - ${dateStr}`);
}

// ==========================================
// 3. QUẢN LÝ DANH SÁCH NODE CON (SLAVE NODES)
// ==========================================
function renderChildNodesUI(masterDataOrList) {
  const container = document.getElementById("child-nodes-container");
  if (!container) return;
  container.innerHTML = "";

  const currentKey = window.getCurrentMasterKey
    ? window.getCurrentMasterKey()
    : null;

  if (!currentKey) {
    updateChartTitle(null);
    const emptyMasterCard = document.createElement("div");
    emptyMasterCard.className =
      "col-span-1 md:col-span-3 text-center py-6 text-slate-400 text-xs italic bg-slate-800/40 rounded-xl border border-slate-700/50";
    emptyMasterCard.innerText =
      "Bạn chưa tạo Trạm Master nào. Hãy nhấn '+ Thêm Trạm Master' hoặc click lên bản đồ để tạo trạm đầu tiên.";
    container.appendChild(emptyMasterCard);
    return;
  }

  const masterData =
    masterDataOrList && !Array.isArray(masterDataOrList)
      ? masterDataOrList
      : window.MASTER_NODES_DATA
        ? window.MASTER_NODES_DATA[currentKey]
        : null;

  if (!masterData) return;

  const childNodesList = Array.isArray(masterDataOrList)
    ? masterDataOrList
    : masterData.childNodes || [];
  const disabledList = masterData.disabledNodes || [];
  const selectedSlaveId = window.getSelectedSlaveId
    ? window.getSelectedSlaveId()
    : masterData.selectedSlaveId;

  updateChartTitle(selectedSlaveId);

  if (childNodesList.length === 0) {
    const emptyCard = document.createElement("div");
    emptyCard.className =
      "col-span-1 md:col-span-3 text-center py-6 text-slate-400 text-xs italic bg-slate-800/40 rounded-xl border border-slate-700/50";
    emptyCard.innerText =
      "Chưa có Node con nào thuộc Trạm Master này. Hãy nhấn nút '+ Thêm Node Con' và nhập đúng mã node_id trên Supabase.";
    container.appendChild(emptyCard);
    return;
  }

  childNodesList.forEach((nodeId, idx) => {
    const isSelected = nodeId === selectedSlaveId;
    const isDisabled = disabledList.includes(nodeId);
    const cachedLogs = nodeHistoryCache[nodeId] || [];
    const latestCached = cachedLogs.length > 0 ? cachedLogs[0] : null;

    const soilDisplay = isDisabled
      ? "Tạm ngưng"
      : latestCached
        ? `${formatMetric(latestCached.soil_moisture, 1)} %`
        : "-- %";
    const tempDisplay = isDisabled
      ? "Tạm ngưng"
      : latestCached
        ? `${formatMetric(latestCached.temperature, 1)} °C`
        : "-- °C";

    const card = document.createElement("div");
    card.onclick = () => window.selectSlaveNode(nodeId);
    card.className = `p-3.5 rounded-xl space-y-2.5 relative cursor-pointer transition border ${
      isDisabled
        ? "bg-slate-900/50 border-slate-700/50 opacity-60"
        : isSelected
          ? "bg-emerald-950/40 border-emerald-400 ring-1 ring-emerald-400/60 shadow-lg"
          : "bg-slate-800/70 border-slate-700 hover:border-emerald-500/50"
    }`;

    card.innerHTML = `
      <div class="flex justify-between items-start gap-2">
        <span class="font-bold text-xs ${isDisabled ? "text-slate-400 line-through" : "text-emerald-400"} flex items-center space-x-1.5 pt-0.5">
          <i class="fa-solid fa-microchip"></i>
          <span>Node ${idx + 1}: ${nodeId}</span>
        </span>

        <div class="flex items-center space-x-1.5 flex-shrink-0">
          <span class="text-[10px] px-2 py-0.5 rounded-full font-semibold ${
            isSelected
              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
              : "bg-slate-700/70 text-slate-400"
          }">
            ${isSelected ? "📊 Đang xem" : "Chọn xem"}
          </span>

          <button
            onclick="event.stopPropagation(); window.toggleSlaveNodeActive('${nodeId}')"
            class="px-2 py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer border ${
              isDisabled
                ? "bg-slate-800 text-slate-300 border-slate-600 hover:bg-emerald-600/20 hover:text-emerald-300"
                : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-amber-500/20 hover:text-amber-300"
            }"
            title="${isDisabled ? "Bấm để kích hoạt lại Node này" : "Bấm để tạm ngưng Node không dùng"}"
          >
            ${isDisabled ? "⚪ Không dùng" : "🟢 Đang dùng"}
          </button>

          <button
            onclick="event.stopPropagation(); window.deleteSlaveNodeFromMaster('${nodeId}')"
            class="bg-red-500/15 hover:bg-red-600 text-red-400 hover:text-white border border-red-500/30 px-2 py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer"
            title="Xóa Node con này"
          >
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>

      <div class="text-[11px] text-slate-300 space-y-1">
        <div class="flex justify-between">
          <span>Độ ẩm đất (LoRa):</span>
          <b id="slave-soil-${nodeId}" class="${isDisabled ? "text-slate-500" : "text-emerald-300"}">${soilDisplay}</b>
        </div>
        <div class="flex justify-between">
          <span>Nhiệt độ khí:</span>
          <b id="slave-temp-${nodeId}" class="${isDisabled ? "text-slate-500" : "text-amber-300"}">${tempDisplay}</b>
        </div>
        <div class="flex justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-700/50">
          <span>Lịch sử Supabase:</span>
          <span id="slave-count-${nodeId}" class="font-mono text-slate-300">${cachedLogs.length > 0 ? `${cachedLogs.length} bản ghi gần nhất` : "Đang chờ đồng bộ..."}</span>
        </div>
      </div>
    `;
    container.appendChild(card);
  });
}

function updateChartTitle(selectedSlaveId) {
  const canvas = document.getElementById("sensorChart");
  if (!canvas) return;
  const heading = canvas.closest(".glass")?.querySelector("h2 span");
  if (heading) {
    heading.innerText = selectedSlaveId
      ? `Biểu Đồ 10 Lần Đo Gần Nhất - Node (${selectedSlaveId})`
      : "Biểu Đồ Xu Hướng Cảm Biến (Chưa chọn Node con)";
  }
}

function openAddSlaveModal() {
  const currentKey = window.getCurrentMasterKey
    ? window.getCurrentMasterKey()
    : null;
  if (!currentKey) {
    alert("⚠️ Vui lòng thêm ít nhất 01 Trạm Master trước khi thêm Node con!");
    return;
  }
  const modal = document.getElementById("add-slave-modal");
  if (modal) modal.classList.remove("hidden");
}

function closeAddSlaveModal() {
  const modal = document.getElementById("add-slave-modal");
  if (modal) modal.classList.add("hidden");
  const input = document.getElementById("new-slave-id");
  if (input) input.value = "";
}

async function handleAddSlaveNode(event) {
  if (event) event.preventDefault();
  const slaveIdInput = document.getElementById("new-slave-id");
  if (!slaveIdInput) return;
  const slaveId = slaveIdInput.value.trim();

  if (slaveId && typeof window.addSlaveNodeToCurrentMaster === "function") {
    const success = window.addSlaveNodeToCurrentMaster(slaveId);
    if (success) {
      closeAddSlaveModal();
      renderChildNodesUI();
      // Nạp ngay 10 bản ghi gần nhất từ Supabase cho Node con vừa tạo
      await fetchSensorData(10);
    }
  }
}

// ==========================================
// 4. ĐỌC DỮ LIỆU TỪ SUPABASE THEO TỪNG NODE CON (CHỐNG LẤY NHẦM)
// ==========================================
function resetSensorDisplay() {
  safeSetInnerText("card-temp", "-- °C");
  safeSetInnerText("card-humidity", "-- %");
  safeSetInnerText("card-soil", "-- %");
  safeSetInnerText("card-light", "-- Lux");
  safeSetInnerText("card-battery", "-- %");

  if (chart) {
    chart.data.labels = [];
    chart.data.datasets[0].data = [];
    chart.data.datasets[1].data = [];
    chart.update();
  }
}

function formatMetric(val, decimals = 1) {
  if (val === undefined || val === null || isNaN(Number(val))) return "--";
  return Number(Number(val).toFixed(decimals));
}

function applyNodeLogsToUI(slaveId, nodeLogs) {
  const latest = nodeLogs[0];
  const tempVal = formatMetric(latest.temperature, 1);
  const humVal = formatMetric(latest.humidity, 1);
  const soilVal = formatMetric(latest.soil_moisture, 1);
  const lightVal = formatMetric(latest.light_lux, 0);
  const batVal = formatMetric(latest.battery, 0);

  safeSetInnerText("card-temp", `${tempVal} °C`);
  safeSetInnerText("card-humidity", `${humVal} %`);
  safeSetInnerText("card-soil", `${soilVal} %`);
  safeSetInnerText("card-light", `${lightVal} Lux`);
  safeSetInnerText("card-battery", `${batVal} %`);

  safeSetInnerText(`slave-soil-${slaveId}`, `${soilVal} %`);
  safeSetInnerText(`slave-temp-${slaveId}`, `${tempVal} °C`);
  safeSetInnerText(
    `slave-count-${slaveId}`,
    `${nodeLogs.length} bản ghi gần nhất`,
  );

  updateChart(nodeLogs);
}

async function fetchSensorData(limit = 10) {
  const currentKey = window.getCurrentMasterKey
    ? window.getCurrentMasterKey()
    : null;
  const masterData =
    currentKey && window.MASTER_NODES_DATA
      ? window.MASTER_NODES_DATA[currentKey]
      : null;
  const childNodes = masterData?.childNodes || [];
  const disabledNodes = masterData?.disabledNodes || [];
  const requestedSlaveId = window.getSelectedSlaveId
    ? window.getSelectedSlaveId()
    : null;

  if (
    !currentKey ||
    childNodes.length === 0 ||
    !requestedSlaveId ||
    disabledNodes.includes(requestedSlaveId)
  ) {
    resetSensorDisplay();
    return;
  }

  if (
    nodeHistoryCache[requestedSlaveId] &&
    nodeHistoryCache[requestedSlaveId].length > 0
  ) {
    applyNodeLogsToUI(requestedSlaveId, nodeHistoryCache[requestedSlaveId]);
  }

  for (const nodeId of childNodes) {
    if (disabledNodes.includes(nodeId)) continue;

    try {
      const cleanId = String(nodeId).trim();
      const url = `${SUPABASE_URL}/sensor_logs?node_id=eq.${encodeURIComponent(cleanId)}&order=created_at.desc&limit=${limit}`;

      const res = await fetch(url, {
        method: "GET",
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          "Content-Type": "application/json",
        },
      });

      if (!res.ok) {
        console.error(`Lỗi Supabase HTTP ${res.status} cho ${cleanId}`);
        continue;
      }

      const nodeLogs = await res.json();

      if (!Array.isArray(nodeLogs) || nodeLogs.length === 0) {
        safeSetInnerText(
          `slave-count-${nodeId}`,
          `Không tìm thấy mã "${cleanId}"`,
        );
        if (nodeId === requestedSlaveId) resetSensorDisplay();
        continue;
      }

      nodeHistoryCache[nodeId] = nodeLogs;

      const latest = nodeLogs[0];
      safeSetInnerText(
        `slave-soil-${nodeId}`,
        `${formatMetric(latest.soil_moisture, 1)} %`,
      );
      safeSetInnerText(
        `slave-temp-${nodeId}`,
        `${formatMetric(latest.temperature, 1)} °C`,
      );
      safeSetInnerText(
        `slave-count-${nodeId}`,
        `${nodeLogs.length} bản ghi gần nhất`,
      );

      if (nodeId === requestedSlaveId) {
        applyNodeLogsToUI(nodeId, nodeLogs);
      }
    } catch (err) {
      console.error(`Lỗi đọc dữ liệu Supabase cho ${nodeId}:`, err);
    }
  }
}

// ==========================================
// 5. THỜI TIẾT THỰC TẾ & DỰ BÁO 7 NGÀY THEO TỌA ĐỘ GPS TRẠM MASTER
// ==========================================
function formatCleanLocationName(rawLocation) {
  if (!rawLocation) return "Nông trại";
  return rawLocation
    .replace(/,\s*Việt Nam$/i, "")
    .replace(/\s+\d{5,6}(?=,|$)/g, "")
    .trim();
}

function mapWeatherCodeToInfo(code) {
  if (code === 0) {
    return { desc: "Trời quang, nắng đẹp", icon: "fa-sun text-amber-400" };
  }
  if (code === 1 || code === 2) {
    return {
      desc: "Nắng nhẹ, mây rải rác",
      icon: "fa-cloud-sun text-amber-300",
    };
  }
  if (code === 3) {
    return { desc: "Nhiều mây, trời dịu", icon: "fa-cloud text-slate-300" };
  }
  if (code === 45 || code === 48) {
    return { desc: "Có sương mù nhẹ", icon: "fa-smog text-slate-400" };
  }
  if ([51, 53, 55, 56, 57].includes(code)) {
    return { desc: "Mưa phùn nhẹ", icon: "fa-cloud-rain text-blue-300" };
  }
  if ([61, 63, 65, 66, 67].includes(code)) {
    return { desc: "Có mưa rào", icon: "fa-cloud-showers-heavy text-blue-400" };
  }
  if ([80, 81, 82].includes(code)) {
    return { desc: "Mưa rào rải rác", icon: "fa-cloud-sun-rain text-blue-400" };
  }
  if ([95, 96, 99].includes(code)) {
    return {
      desc: "Mưa dông, có sấm sét",
      icon: "fa-cloud-bolt text-indigo-400",
    };
  }
  return { desc: "Mây thay đổi", icon: "fa-cloud-sun text-amber-300" };
}

function applyWeatherToUI(weatherObj, locationName) {
  if (!weatherObj) return;
  const cleanLocation = formatCleanLocationName(locationName);

  safeSetInnerText("weather-temp", `${weatherObj.temp}°C`);
  safeSetInnerText("weather-desc", weatherObj.description);
  safeSetInnerText("farm-location", cleanLocation);
  safeSetInnerText("farm-temp", `${weatherObj.temp} °C`);
  safeSetInnerText("farm-humidity", `${weatherObj.humidity} %`);
  safeSetInnerText("farm-weather-desc", weatherObj.description);

  // Tự động điều chỉnh gợi ý tưới nước theo xác suất mưa ban ngày hôm nay
  const todayForecast = weatherObj.daily && weatherObj.daily[0];
  const rainProb = todayForecast ? todayForecast.rainProb : 0;
  const adviceBox = document
    .querySelector("#farm-weather-desc")
    ?.closest(".glass")
    ?.querySelector(".bg-emerald-950\\/40");

  if (adviceBox) {
    if (rainProb >= 60) {
      adviceBox.innerHTML = `🌧️ Xác suất mưa ban ngày hôm nay cao (<b>${rainProb}%</b>): <b>Hạn chế bật máy bơm</b> để tránh ngập úng rễ sầu riêng.`;
    } else {
      adviceBox.innerHTML = `☀️ Khung giờ lý tưởng tưới cây hôm nay: <b>06:00 - 08:00 AM</b> hoặc <b>17:00 - 18:30 PM</b> (Khả năng mưa: ${rainProb}%).`;
    }
  }
}

async function fetchWeatherByCoords(lat, lng, locationName, masterKey) {
  if (lat === undefined || lat === null || lng === undefined || lng === null) {
    return null;
  }
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (isNaN(numLat) || isNaN(numLng)) return null;

  safeSetInnerText("weather-desc", "Đang cập nhật...");

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${numLat}&longitude=${numLng}&current=temperature_2m,relative_humidity_2m,weather_code&hourly=temperature_2m,relative_humidity_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`;
    const resp = await fetch(url);
    const data = await resp.json();

    if (!data || !data.current || !data.daily) {
      throw new Error("Không có dữ liệu từ API thời tiết");
    }

    const currentInfo = mapWeatherCodeToInfo(data.current.weather_code);
    const dailyList = [];

    for (let i = 0; i < data.daily.time.length; i++) {
      const dateStr = data.daily.time[i];
      const minT = Math.round(data.daily.temperature_2m_min[i]);
      const maxT = Math.round(data.daily.temperature_2m_max[i]);

      const hourlyItems = [];
      const daytimeHums = [];
      const daytimeRains = [];
      const daytimeCodes = [];

      if (data.hourly && data.hourly.time) {
        for (let h = 0; h < data.hourly.time.length; h++) {
          const tStr = data.hourly.time[h];
          if (tStr.startsWith(dateStr)) {
            const hourPart = tStr.split("T")[1];
            const hourNum = parseInt(hourPart.split(":")[0], 10);
            const hHum = data.hourly.relative_humidity_2m[h];
            const hRain = data.hourly.precipitation_probability[h] ?? 0;
            const hCode = data.hourly.weather_code[h];

            // Chỉ tổng hợp khung giờ ban ngày (06:00 - 18:00) để phản ánh đúng thời tiết trong ngày
            if (hourNum >= 6 && hourNum <= 18) {
              daytimeHums.push(hHum);
              daytimeRains.push(hRain);
              daytimeCodes.push(hCode);
            }

            if (hourNum % 3 === 0) {
              const hInfo = mapWeatherCodeToInfo(hCode);
              hourlyItems.push({
                time: hourPart,
                temp: `${Math.round(data.hourly.temperature_2m[h])}°C`,
                hum: `${hHum}%`,
                rain: `${hRain}%`,
                icon: hInfo.icon,
                desc: hInfo.desc,
              });
            }
          }
        }
      }

      // Chọn trạng thái thời tiết xuất hiện nhiều nhất vào ban ngày thay vì lấy mã xấu nhất cả đêm
      let dominantCode = data.daily.weather_code[i];
      if (daytimeCodes.length > 0) {
        const freq = {};
        let maxCount = 0;
        daytimeCodes.forEach((c) => {
          freq[c] = (freq[c] || 0) + 1;
          if (freq[c] > maxCount) {
            maxCount = freq[c];
            dominantCode = c;
          }
        });
      }

      const dInfo = mapWeatherCodeToInfo(dominantCode);
      const avgHum =
        daytimeHums.length > 0
          ? Math.round(
              daytimeHums.reduce((a, b) => a + b, 0) / daytimeHums.length,
            )
          : data.current.relative_humidity_2m;

      const avgRainProb =
        daytimeRains.length > 0
          ? Math.round(
              daytimeRains.reduce((a, b) => a + b, 0) / daytimeRains.length,
            )
          : (data.daily.precipitation_probability_max[i] ?? 0);

      dailyList.push({
        date: dateStr,
        tempRange: `${minT}°C - ${maxT}°C`,
        avgHumidity: `${avgHum}%`,
        rainProb: avgRainProb,
        description: dInfo.desc,
        icon: dInfo.icon,
        hourly: hourlyItems,
      });
    }

    const weatherPayload = {
      version: 2,
      temp: Number(data.current.temperature_2m).toFixed(1),
      humidity: data.current.relative_humidity_2m,
      description: currentInfo.desc,
      icon: currentInfo.icon,
      updatedAt: new Date().toISOString(),
      daily: dailyList,
    };

    const targetKey =
      masterKey ||
      (typeof window.getCurrentMasterKey === "function"
        ? window.getCurrentMasterKey()
        : null);

    if (
      targetKey &&
      window.MASTER_NODES_DATA &&
      window.MASTER_NODES_DATA[targetKey]
    ) {
      window.MASTER_NODES_DATA[targetKey].weather = weatherPayload;
      if (typeof window.saveMasterNodesToStorage === "function") {
        window.saveMasterNodesToStorage();
      }
    }

    const activeKey =
      typeof window.getCurrentMasterKey === "function"
        ? window.getCurrentMasterKey()
        : targetKey;

    if (!targetKey || targetKey === activeKey) {
      applyWeatherToUI(weatherPayload, locationName);
    }

    return weatherPayload;
  } catch (err) {
    console.error("Lỗi lấy thời tiết theo tọa độ:", err);
    safeSetInnerText("weather-desc", "Lỗi kết nối thời tiết");
    return null;
  }
}

async function fetchWeather() {
  const activeKey =
    typeof window.getCurrentMasterKey === "function"
      ? window.getCurrentMasterKey()
      : null;
  const master =
    activeKey && window.MASTER_NODES_DATA
      ? window.MASTER_NODES_DATA[activeKey]
      : null;

  if (master) {
    await fetchWeatherByCoords(
      master.lat,
      master.lng,
      master.location,
      activeKey,
    );
  }
}

async function openWeatherForecastModal() {
  const modal = document.getElementById("weather-forecast-modal");
  const container = document.getElementById("forecast-7days-list");
  if (!modal || !container) return;

  modal.classList.remove("hidden");

  const activeKey =
    typeof window.getCurrentMasterKey === "function"
      ? window.getCurrentMasterKey()
      : null;
  const master =
    activeKey && window.MASTER_NODES_DATA
      ? window.MASTER_NODES_DATA[activeKey]
      : null;

  if (!master) {
    safeSetInnerText("forecast-modal-city", "Chưa có trạm");
    container.innerHTML = `<div class="text-center py-8 text-amber-400 text-xs">Bạn chưa tạo Trạm Master nào. Hãy nhấn '+ Thêm Trạm Master' để xem dự báo thời tiết.</div>`;
    return;
  }

  const locationName = formatCleanLocationName(master.location);
  safeSetInnerText("forecast-modal-city", locationName);

  let weatherData = master.weather;

  if (
    !weatherData ||
    weatherData.version !== 2 ||
    !weatherData.daily ||
    weatherData.daily.length === 0
  ) {
    container.innerHTML = `
      <div class="text-center py-8 text-slate-400 font-medium animate-pulse text-xs">
        <i class="fa-solid fa-spinner fa-spin text-lg mb-2 text-emerald-400"></i>
        <p>Đang tải dự báo thời tiết khu vực ${locationName}...</p>
      </div>
    `;
    weatherData = await fetchWeatherByCoords(
      master.lat,
      master.lng,
      master.location,
      activeKey,
    );
  }

  if (!weatherData || !weatherData.daily || weatherData.daily.length === 0) {
    container.innerHTML = `<div class="text-center py-6 text-amber-400 text-xs">Không thể kết nối máy chủ thời tiết. Vui lòng thử lại sau.</div>`;
    return;
  }

  container.innerHTML = "";
  const daysOfWeek = [
    "Chủ Nhật",
    "Thứ Hai",
    "Thứ Ba",
    "Thứ Tư",
    "Thứ Năm",
    "Thứ Sáu",
    "Thứ Bảy",
  ];

  weatherData.daily.forEach((dayData, i) => {
    const [y, m, d] = dayData.date.split("-").map(Number);
    const dateObj = new Date(y, m - 1, d);
    const dayName = i === 0 ? "Hôm nay" : daysOfWeek[dateObj.getDay()];
    const dateFormatted = `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;

    const hourlyHTML = dayData.hourly
      .map(
        (h) => `
          <div class="bg-slate-900/90 p-2.5 rounded-xl text-center border border-slate-700/60 shadow-inner">
            <p class="text-[11px] text-slate-400 font-mono font-bold">${h.time}</p>
            <div class="my-1 text-base"><i class="fa-solid ${h.icon}"></i></div>
            <p class="text-xs font-bold text-amber-300">${h.temp}</p>
            <p class="text-[10px] text-blue-400 mt-0.5"><i class="fa-solid fa-droplet text-[9px]"></i> ${h.hum}</p>
            <p class="text-[10px] text-cyan-300 mt-0.5"><i class="fa-solid fa-umbrella text-[9px]"></i> ${h.rain}</p>
          </div>
        `,
      )
      .join("");

    container.innerHTML += `
      <div class="bg-slate-800/90 rounded-xl border border-slate-700/80 overflow-hidden shadow">
        <div onclick="toggleHourlyForecast(${i})" class="p-4 flex items-center justify-between cursor-pointer hover:bg-slate-700/50 transition select-none">
          <div class="flex items-center space-x-3">
            <div class="text-2xl w-8 text-center"><i class="fa-solid ${dayData.icon}"></i></div>
            <div>
              <p class="font-bold text-slate-200 text-sm">${dayName} <span class="text-slate-400 font-normal">(${dateFormatted})</span></p>
              <p class="text-xs text-slate-400 mt-0.5">${dayData.description}</p>
            </div>
          </div>
          <div class="flex items-center space-x-4 text-right">
            <div>
              <p class="font-bold text-amber-300 text-sm">${dayData.tempRange}</p>
              <p class="text-xs text-blue-400">Độ ẩm TB: ${dayData.avgHumidity} • Mưa: ${dayData.rainProb}%</p>
            </div>
            <i id="arrow-icon-${i}" class="fa-solid fa-chevron-down text-slate-400 text-sm transition-transform duration-300" style="${i === 0 ? "transform: rotate(180deg);" : ""}"></i>
          </div>
        </div>

        <div id="hourly-container-${i}" class="${i === 0 ? "" : "hidden"} bg-slate-950/70 p-4 border-t border-slate-700/60">
          <p class="text-xs font-bold text-emerald-400 mb-2.5 flex items-center space-x-1.5">
            <i class="fa-regular fa-clock"></i>
            <span>Dự báo các khung giờ trong ngày (${dayName} - ${dateFormatted}):</span>
          </p>
          <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2.5">
            ${hourlyHTML}
          </div>
        </div>
      </div>
    `;
  });
}

function toggleHourlyForecast(index) {
  const container = document.getElementById(`hourly-container-${index}`);
  const arrow = document.getElementById(`arrow-icon-${index}`);

  if (container) {
    const isHidden = container.classList.contains("hidden");
    if (isHidden) {
      container.classList.remove("hidden");
      if (arrow) arrow.style.transform = "rotate(180deg)";
    } else {
      container.classList.add("hidden");
      if (arrow) arrow.style.transform = "rotate(0deg)";
    }
  }
}

function closeWeatherForecastModal() {
  const modal = document.getElementById("weather-forecast-modal");
  if (modal) modal.classList.add("hidden");
}

// ==========================================
// 6. XUẤT EXCEL & CHATBOT AI
// ==========================================
function exportExcel() {
  window.open(`${API_BASE}/export/excel`, "_blank");
}

function toggleChatbox() {
  const chatWindow = document.getElementById("chatbox-window");
  if (chatWindow) chatWindow.classList.toggle("hidden");
}

async function sendChatMessage() {
  const input = document.getElementById("chat-input");
  if (!input) return;
  const msg = input.value.trim();
  if (!msg) return;

  const chatContainer = document.getElementById("chat-messages");
  if (chatContainer) {
    chatContainer.innerHTML += `<div class="bg-emerald-600/80 text-white p-2.5 rounded-xl ml-auto max-w-[85%]">${msg}</div>`;
    input.value = "";
    chatContainer.scrollTop = chatContainer.scrollHeight;

    const loadingId = "loading-" + Date.now();
    chatContainer.innerHTML += `<div id="${loadingId}" class="bg-slate-700/60 text-slate-400 p-2.5 rounded-xl max-w-[85%]">AI đang suy nghĩ...</div>`;

    try {
      const res = await fetch(`${API_BASE}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg }),
      });
      const data = await res.json();
      const loadingEl = document.getElementById(loadingId);
      if (loadingEl) loadingEl.remove();
      chatContainer.innerHTML += `<div class="bg-slate-700/60 text-slate-200 p-2.5 rounded-xl max-w-[85%]">${data.reply}</div>`;
    } catch (err) {
      const loadingEl = document.getElementById(loadingId);
      if (loadingEl) loadingEl.innerText = "Lỗi kết nối tới AI!";
    }
    chatContainer.scrollTop = chatContainer.scrollHeight;
  }
}

// ==========================================
// 7. CẤU HÌNH BIỂU ĐỒ CHART.JS (10 LẦN GẦN NHẤT)
// ==========================================
function initChart() {
  const canvas = document.getElementById("sensorChart");
  if (!canvas) return;
  if (chart) {
    chart.destroy();
  }
  const ctx = canvas.getContext("2d");
  chart = new Chart(ctx, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        {
          label: "Nhiệt độ (°C)",
          data: [],
          borderColor: "#f59e0b",
          backgroundColor: "rgba(245,158,11,0.1)",
          tension: 0.3,
          fill: true,
        },
        {
          label: "Độ ẩm đất (%)",
          data: [],
          borderColor: "#10b981",
          backgroundColor: "rgba(16,185,129,0.1)",
          tension: 0.3,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: "#94a3b8", font: { size: 11 } } } },
      scales: {
        x: {
          ticks: { color: "#64748b" },
          grid: { color: "rgba(255,255,255,0.05)" },
        },
        y: {
          ticks: { color: "#64748b" },
          grid: { color: "rgba(255,255,255,0.05)" },
        },
      },
    },
  });
}

function updateChart(logs) {
  if (!chart) return;
  const reversed = [...logs].reverse();
  chart.data.labels = reversed.map((l) =>
    new Date(l.created_at).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  );
  chart.data.datasets[0].data = reversed.map((l) =>
    formatMetric(l.temperature, 1),
  );
  chart.data.datasets[1].data = reversed.map((l) =>
    formatMetric(l.soil_moisture, 1),
  );
  chart.update();
}

// ==========================================
// GẮN CÁC HÀM XỬ LÝ VÀ DỮ LIỆU VÀO PHẠM VI TOÀN CỤC (WINDOW)
// ==========================================
window.handleLogin = handleLogin;
window.handleLogout = handleLogout;
window.fetchSensorData = fetchSensorData;
window.resetSensorDisplay = resetSensorDisplay;
window.renderChildNodesUI = renderChildNodesUI;
window.renderMasterPumpAndChildNodes = renderChildNodesUI;
window.openAddSlaveModal = openAddSlaveModal;
window.closeAddSlaveModal = closeAddSlaveModal;
window.handleAddSlaveNode = handleAddSlaveNode;
window.exportExcel = exportExcel;
window.toggleChatbox = toggleChatbox;
window.sendChatMessage = sendChatMessage;
window.applyWeatherToUI = applyWeatherToUI;
window.fetchWeatherByCoords = fetchWeatherByCoords;
window.fetchWeather = fetchWeather;
window.openWeatherForecastModal = openWeatherForecastModal;
window.closeWeatherForecastModal = closeWeatherForecastModal;
window.toggleHourlyForecast = toggleHourlyForecast;

window.onload = checkAuthSession;
