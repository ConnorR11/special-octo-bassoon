import React, { useEffect, useMemo, useRef, useState } from "react"
import { supabase } from "./lib/supabase"

import {
  RotateCcw,
  CheckCircle2,
  Zap,
  Battery,
  Home,
  PoundSterling,
} from "lucide-react"

import ThirtyYearBreakdown from "./components/EPVS/ThirtyYearBreakdown"
import OpenSolarDesignButton from "./components/EPVS/OpenSolarDesignButton"

const IMPORT_RATE_CAP_PENCE = 26.11

const money = (value) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(Number(value || 0))


const createArray = () => ({
  panelWattage: 0,
  panelCount: 0,
  orientation: 0,
  pitch: 30,
  irradiance: 0,
  shading: 1,
})

const initial = {
  customerName: "",
  address: "",
  postcode: "",

  annualConsumption: "",

  existingSolar: false,
  existingGeneration: 0,

  arrays: [
    createArray(),
    createArray(),
    createArray(),
    createArray(),
    createArray(),
    createArray(),
  ],

  batteryCapacity: "",

  inverterCapacity: "",

  importRate: "",
  exportRate: "",
  standingCharge: "",

  tariff: "Standard Flux",

  fluxDayImport: "",
  fluxDayExport: "",
  fluxImport: "",
  fluxExport: "",
  fluxPeakImport: "",
  fluxPeakExport: "",
  fluxStandingCharge: "",
  fluxRatesRetrievedAt: "",
  fluxGsp: "",
  fluxImportTariffCode: "",
  fluxExportTariffCode: "",

  // EPVS modelling assumptions. Manufacturer values should be used where known.
  inverterEuEfficiency: 97,
  batteryDoD: 95,
  batteryRTE: 94,
  batteryDegradation: 2.5,
  batteryWarrantyYears: 10,
  solarDegradationYear1: 1.0,
  solarDegradation: 0.4,
  solarWarrantyYears: 30,
  existingSolarSelfConsumption: 50,

  paymentMethod: "Finance",

  systemCost: "",
  deposit: "",

  financeProductId: "",
  financeTerm: "",
  financeRate: "",
  financeFactor: "",
}

function OctopusLogo() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
      style={{ display: "block", flexShrink: 0 }}
    >
      <path
        d="M24 5c-8.3 0-15 6.7-15 15v6.5c0 2.4-1.5 4.2-3.5 5.5C3.8 33.2 4.2 37 7 38.5c2.1 1.1 4.3.3 5.4-1.3.1 3.3 2.1 5.8 5 5.8 2.1 0 3.8-1.1 4.8-2.9 0.5 2.3 1.9 3.9 3.8 3.9s3.3-1.6 3.8-3.9c1 1.8 2.7 2.9 4.8 2.9 2.9 0 4.9-2.5 5-5.8 1.1 1.6 3.3 2.4 5.4 1.3 2.8-1.5 3.2-5.3 1.5-6.5-2-1.3-3.5-3.1-3.5-5.5V20C39 11.7 32.3 5 24 5Z"
        fill="#ff48d8"
      />
      <circle cx="18" cy="21" r="4.2" fill="#fff" />
      <circle cx="30" cy="21" r="4.2" fill="#fff" />
      <circle cx="18.8" cy="21" r="2.3" fill="#18005c" />
      <circle cx="30.8" cy="21" r="2.3" fill="#18005c" />
      <path
        d="M19 29c2.8 2.8 7.2 2.8 10 0"
        fill="none"
        stroke="#18005c"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  )
}

function Input({
  label,
  value,
  onChange,
  type = "text",
  step,
  min,
  max,
  disabled = false,
  readOnly = false,
  inputStyle,
}) {
  return (
    <label style={styles.field}>
      <span>{label}</span>

      <input
        type={type}
        value={value ?? ""}
        step={step}
        min={min}
        max={max}
        disabled={disabled}
        readOnly={readOnly}
        style={inputStyle}
        onChange={(event) => {
          const value =
            type === "number"
              ? Number(event.target.value)
              : event.target.value

          onChange(value)
        }}
      />
    </label>
  )
}

function Toggle({ label, value, onChange }) {
  return (
    <label style={styles.toggleRow}>
      <span>{label}</span>

      <button
        type="button"
        onClick={() => onChange(!value)}
        style={{
          ...styles.toggle,
          background: value
            ? "#172554"
            : "#d1d5db",
        }}
      >
        <span
          style={{
            ...styles.toggleKnob,
            transform: value
              ? "translateX(20px)"
              : "translateX(0)",
          }}
        />
      </button>
    </label>
  )
}


const SAP_ZONES = [
  { code: "8S", name: "Dumfries", sunshine: 3.59 },
  { code: "9S", name: "Edinburgh", sunshine: 3.97 },
  { code: "9E", name: "Newcastle", sunshine: 4.25 },
  { code: "14", name: "Glasgow", sunshine: 3.38 },
  { code: "15", name: "Dundee", sunshine: 4.00 },
  { code: "16", name: "Aberdeen", sunshine: 3.97 },
  { code: "17", name: "Inverness", sunshine: 3.42 },
  { code: "19", name: "Kirkwall", sunshine: 3.32 },
]

// Postcode districts are grouped exactly as supplied in the approved postcode table.
const POSTCODE_ZONE_GROUPS = {
  "16": "AB10 AB11 AB12 AB13 AB14 AB15 AB16 AB21 AB22 AB23 AB24 AB25 AB30 AB31 AB32 AB33 AB34 AB35 AB36 AB37 AB38 AB39 AB41 AB42 AB43 AB44 AB45 AB51 AB52 AB53 AB54 AB55 AB56 IV30 IV31 IV32 IV36 PH26",
  "15": "DD1 DD10 DD11 DD2 DD3 DD4 DD5 DD6 DD7 DD8 DD9 EH1 EH10 EH11 EH12 EH13 EH14 EH15 EH16 EH17 EH18 EH19 EH2 EH20 EH21 EH22 EH23 EH24 EH25 EH26 EH27 EH28 EH29 EH3 EH30 EH31 EH32 EH33 EH34 EH35 EH36 EH37 EH38 EH39 EH4 EH40 EH41 EH42 EH47 EH48 EH49 EH5 EH51 EH52 EH53 EH54 EH55 EH6 EH7 EH77 EH8 EH9 EH91 EH95 EH99 KY1 KY10 KY11 KY12 KY13 KY14 KY15 KY16 KY2 KY3 KY4 KY5 KY6 KY7 KY8 KY9 PH1 PH10 PH11 PH12 PH13 PH14 PH15 PH16 PH17 PH18 PH2 PH3 PH4 PH5 PH6 PH7 PH8 PH9",
  "8S": "DG1 DG10 DG11 DG12 DG13 DG14 DG16 DG2 DG3 DG4 DG5 DG6 DG7 DG8 DG9",
  "9S": "EH43 EH44 EH45 EH46 TD1 TD10 TD11 TD13 TD14 TD2 TD3 TD4 TD5 TD6 TD7 TD8 TD9",
  "14": "FK1 FK10 FK11 FK12 FK13 FK14 FK15 FK16 FK17 FK18 FK19 FK2 FK20 FK21 FK3 FK4 FK5 FK6 FK7 FK8 FK9 G1 G11 G12 G13 G14 G15 G2 G20 G21 G22 G23 G3 G31 G32 G33 G34 G4 G40 G41 G42 G43 G44 G45 G46 G5 G51 G52 G53 G58 G60 G61 G62 G63 G64 G65 G66 G67 G68 G69 G71 G72 G73 G74 G75 G76 G77 G78 G81 G82 G83 G84 G9 KA1 KA10 KA11 KA12 KA13 KA14 KA15 KA16 KA17 KA18 KA19 KA2 KA20 KA21 KA22 KA23 KA24 KA25 KA26 KA27 KA28 KA29 KA3 KA30 KA4 KA5 KA6 KA7 KA8 KA9 ML1 ML10 ML11 ML12 ML2 ML3 ML4 ML5 ML6 ML7 ML8 ML9 PA1 PA10 PA11 PA12 PA13 PA14 PA15 PA16 PA17 PA18 PA19 PA2 PA20 PA21 PA22 PA23 PA24 PA25 PA26 PA27 PA28 PA29 PA3 PA30 PA31 PA32 PA33 PA34 PA35 PA36 PA37 PA38 PA4 PA41 PA42 PA43 PA44 PA45 PA46 PA47 PA48 PA49 PA5 PA6 PA60 PA61 PA62 PA63 PA64 PA65 PA66 PA67 PA68 PA69 PA7 PA70 PA71 PA72 PA73 PA74 PA75 PA76 PA77 PA78 PA8 PA80 PA9 PH49 PH50",
  "17": "IV1 IV10 IV11 IV12 IV13 IV14 IV15 IV16 IV17 IV18 IV19 IV2 IV20 IV21 IV22 IV23 IV24 IV25 IV26 IV27 IV28 IV3 IV4 IV40 IV41 IV42 IV43 IV44 IV45 IV46 IV47 IV48 IV49 IV5 IV51 IV52 IV53 IV54 IV55 IV56 IV6 IV63 IV7 IV8 IV9 KW1 KW10 KW11 KW12 KW13 KW14 KW2 KW3 KW5 KW6 KW7 KW8 KW9 PH19 PH20 PH21 PH22 PH23 PH24 PH25 PH30 PH31 PH32 PH33 PH34 PH35 PH36 PH37 PH38 PH39 PH40 PH41 PH42 PH43 PH44",
  "19": "KW15 KW16 KW17",
  "9E": "TD12 TD15",
}

const POSTCODE_TO_SAP_ZONE = Object.fromEntries(
  Object.entries(POSTCODE_ZONE_GROUPS).flatMap(([zoneCode, districts]) =>
    districts.split(/\s+/).map((district) => [district, zoneCode])
  )
)

function inferSapZone(postcode) {
  const compact = String(postcode || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
  // Prefer parsing the complete UK postcode so outward districts such as ML1
  // are not accidentally read as ML14 when the space is omitted.
  const outward =
    compact.match(/^([A-Z]{1,2}\d[A-Z\d]?)\d[A-Z]{2}$/)?.[1] ||
    compact.match(/^[A-Z]{1,2}\d{1,2}/)?.[0]
  const code = outward ? POSTCODE_TO_SAP_ZONE[outward] : null
  return code || null
}

export function getSapZone(postcode) {
  const code = inferSapZone(postcode)
  return code ? SAP_ZONES.find((zone) => zone.code === code) || null : null
}

function fluxProfileForConsumption(consumption) {
  const kwh = Number(consumption || 0)
  if (kwh < 2000) return { day: 0.61, flux: 0.15, peak: 0.24 }
  if (kwh < 3000) return { day: 0.63, flux: 0.12, peak: 0.25 }
  if (kwh < 4000) return { day: 0.64, flux: 0.10, peak: 0.26 }
  if (kwh < 5000) return { day: 0.63, flux: 0.09, peak: 0.28 }
  if (kwh < 6000) return { day: 0.63, flux: 0.08, peak: 0.29 }
  if (kwh < 7000) return { day: 0.62, flux: 0.08, peak: 0.30 }
  if (kwh < 8000) return { day: 0.61, flux: 0.08, peak: 0.31 }
  if (kwh < 9000) return { day: 0.53, flux: 0.15, peak: 0.32 }
  if (kwh < 10000) return { day: 0.54, flux: 0.18, peak: 0.28 }
  if (kwh < 11000) return { day: 0.54, flux: 0.20, peak: 0.26 }
  if (kwh < 12000) return { day: 0.54, flux: 0.21, peak: 0.25 }
  if (kwh < 13000) return { day: 0.54, flux: 0.22, peak: 0.24 }
  if (kwh < 14000) return { day: 0.54, flux: 0.23, peak: 0.23 }
  if (kwh < 15000) return { day: 0.54, flux: 0.24, peak: 0.22 }
  return { day: 0.54, flux: 0.25, peak: 0.21 }
}

const nonNegative = (value) => Math.max(0, Number(value || 0))

function monthlyPaymentForYear(data) {
  const systemCost = Number(data.systemCost || 0)
  const deposit = Number(data.deposit || 0)
  const financeAmount = Math.max(0, systemCost - deposit)
  const factor = Number(data.financeFactor || 0)

  if (financeAmount <= 0 || factor <= 0) return 0

  return (financeAmount / 1000) * factor
}

function calculateStandardFluxYear({
  generation,
  annualConsumption,
  inverterCapacity,
  inverterEuEfficiency,
  batteryCapacity,
  batteryDoD,
  batteryRTE,
  currentImportPence,
  currentExportPence,
  currentStandingPence,
  fluxDayImport,
  fluxDayExport,
  fluxImport,
  fluxExport,
  fluxPeakImport,
  fluxPeakExport,
  fluxStandingCharge,
  sunshineHours,
  existingGeneration,
  existingSolarSelfConsumption,
}) {
  const gen = nonNegative(generation)
  const consumption = nonNegative(annualConsumption)
  const inverter = nonNegative(inverterCapacity)
  const euEfficiency = nonNegative(inverterEuEfficiency) / 100
  const battery = nonNegative(batteryCapacity)
  const dod = nonNegative(batteryDoD) / 100
  const rte = nonNegative(batteryRTE) / 100
  const sunshine = nonNegative(sunshineHours)
  const profile = fluxProfileForConsumption(consumption)

  const currentImport = nonNegative(currentImportPence) / 100
  const currentExport = nonNegative(currentExportPence) / 100
  const currentStanding = nonNegative(currentStandingPence) / 100

  const dayImport = nonNegative(fluxDayImport) / 100
  const dayExport = nonNegative(fluxDayExport) / 100
  const newFluxImport = nonNegative(fluxImport) / 100
  const peakImport = nonNegative(fluxPeakImport) / 100
  const newPeakExport = nonNegative(fluxPeakExport) / 100
  const newStanding = nonNegative(fluxStandingCharge) / 100

  const existingGen = nonNegative(existingGeneration)
  const existingScPct = nonNegative(existingSolarSelfConsumption) / 100
  const existingExportKwh = existingGen * Math.max(0, 1 - existingScPct)

  // EPVS global inverter capacities.
  const inverterSolarSCCapacity = inverter * euEfficiency * sunshine * 337
  const inverterBatterySCCapacity = inverter * sunshine * 337
  const inverterExportCapacity = inverter * sunshine * 365
  const inverterFluxCapacity = inverter * 3 * 365

  // Standard Flux current-grid-consumption solar SC baseline.
  const cappedSolarSC = Math.min(
    inverterSolarSCCapacity,
    gen > 0 ? gen * Math.min(0.75, (consumption * 0.375) / gen) : 0
  )

  const peakSolarSC = Math.min(
    cappedSolarSC,
    consumption * 0.75 * profile.peak * (1 / 3)
  )
  const daySolarSC = nonNegative(cappedSolarSC - peakSolarSC)

  // Existing solar contribution, where applicable.
  const existingGenerationSC = existingGen * Math.min(
    Math.max(0, 0.9 - existingScPct),
    existingGen > 0 ? (consumption * 0.9) / existingGen : 0
  )

  // EPVS battery capacities include DoD, RTE and annualised cannibalism.
  const cannibalism = battery * 3.25
  const batterySCCapacity = nonNegative(
    battery * dod * rte * 337 - cannibalism
  )
  const batteryDemandCapacity = nonNegative(
  consumption * 0.9 -
  cappedSolarSC -
  existingGenerationSC
)

  const cappedSolarSCPct =
  gen === 0 ? 0 : cappedSolarSC / gen

const existingSEMPct =
  existingGen === 0
    ? 0
    : Math.min(
        0.9 - existingScPct,
        consumption * 0.9 / existingGen
      )

const existingSEMKwh =
  existingGen * existingSEMPct

const newGenerationBatterySCPct =
  gen === 0
    ? 0
    : Math.max(
        0,
        Math.min(
          0.9 - cappedSolarSCPct,
          (
            (existingSEMKwh === 0
              ? consumption
              : consumption - existingSEMKwh) *
            0.9 / gen
          ) -
          cappedSolarSCPct
        )
      )

const newGenerationBatterySCKwh =
  gen * newGenerationBatterySCPct

const cappedBatterySC = Math.min(
  nonNegative(inverterBatterySCCapacity - cappedSolarSC),
  batterySCCapacity,
  nonNegative(
    newGenerationBatterySCKwh + existingSEMKwh
  )
)

  // Standard Flux battery SC is allocated Peak first, then Day, then Flux.
  const reducedPeakBatteryGC = consumption * 0.9 * profile.peak
  const reducedDayBatteryGC = consumption * 0.9 * profile.day

  const peakBatterySC = Math.min(
    cappedBatterySC,
    nonNegative(reducedPeakBatteryGC - peakSolarSC)
  )
  const dayBatterySC = Math.min(
    nonNegative(cappedBatterySC - peakBatterySC),
    nonNegative(reducedDayBatteryGC - daySolarSC)
  )
  const fluxBatterySC = nonNegative(
    cappedBatterySC - peakBatterySC - dayBatterySC
  )

  const solarBenefit = cappedSolarSC * currentImport
  const batterySelfConsumptionBenefit =
    (peakBatterySC + dayBatterySC + fluxBatterySC) * currentImport

  // Standard Flux force-charge capacity.
  const fcBatteryCapacity = nonNegative(
    battery * dod * rte * 365 - cannibalism
  )

  const fluxImportCapacity = Math.min(
    nonNegative(fcBatteryCapacity - cappedBatterySC),
    nonNegative(inverterFluxCapacity - consumption * profile.flux)
  )

  const peakExportCapacity = Math.min(
    fluxImportCapacity,
    nonNegative(inverterFluxCapacity - consumption * profile.peak)
  )

  const peakDemandAfterSC = Math.min(
    nonNegative(fluxImportCapacity - peakExportCapacity),
    nonNegative(
      consumption * profile.peak - peakSolarSC - peakBatterySC
    )
  )

  const dayDemandAfterSC = Math.min(
    nonNegative(
      fluxImportCapacity - peakExportCapacity - peakDemandAfterSC
    ),
    nonNegative(
      consumption * profile.day - daySolarSC - dayBatterySC
    )
  )

  const fluxDemandAfterSC = Math.min(
    nonNegative(
      fluxImportCapacity - peakExportCapacity - peakDemandAfterSC - dayDemandAfterSC
    ),
    nonNegative(consumption * profile.flux - fluxBatterySC)
  )

  const fluxExportCostToCharge = fluxImportCapacity * newFluxImport
  const fluxDemandCostToCharge =
    (peakDemandAfterSC + dayDemandAfterSC + fluxDemandAfterSC) * newFluxImport

  const peakExportBenefit =
    peakExportCapacity * newPeakExport - fluxExportCostToCharge

  const peakDemandSavings =
    peakDemandAfterSC * (currentImport - newFluxImport)
  const dayDemandSavings =
    dayDemandAfterSC * (currentImport - dayImport)
  const fluxDemandSavings =
    fluxDemandAfterSC * (currentImport - newFluxImport)

  const forceChargeBenefit =
    peakExportCapacity * newPeakExport - fluxExportCostToCharge

  // Residual solar export plus the peak force-charge export.
  const cappedExportKwh = Math.min(
    nonNegative(inverterExportCapacity - cappedSolarSC - cappedBatterySC),
    nonNegative(
      gen + existingExportKwh - cappedSolarSC - cappedBatterySC
    )
  )

  const residualExportBenefit =
    cappedExportKwh * dayExport - existingExportKwh * currentExport

  const exportBenefit = residualExportBenefit
  const exportKwh = cappedExportKwh + peakExportCapacity

  const unmetPeakKwh = nonNegative(
    consumption * profile.peak -
    peakSolarSC -
    peakBatterySC -
    peakDemandAfterSC
  )
  const unmetDayKwh = nonNegative(
    consumption * profile.day -
    daySolarSC -
    dayBatterySC -
    dayDemandAfterSC
  )
  const unmetFluxKwh = nonNegative(
    consumption * profile.flux -
    fluxBatterySC -
    fluxDemandAfterSC
  )

  // EPVS bill before/after installation.
  const billPreInstall =
    consumption * currentImport +
    currentStanding * 365 -
    existingExportKwh * currentExport

  const billPostInstall =
    unmetPeakKwh * peakImport +
    unmetDayKwh * dayImport +
    unmetFluxKwh * newFluxImport +
    fluxExportCostToCharge +
    fluxDemandCostToCharge +
    newStanding * 365

  const annualSaving = billPreInstall - billPostInstall

  return {
    profile,
    inverterSolarSCCapacity,
    inverterBatterySCCapacity,
    inverterExportCapacity,
    inverterFluxCapacity,
    cappedSolarSC,
    peakSolarSC,
    daySolarSC,
    cappedBatterySC,
    peakBatterySC,
    dayBatterySC,
    fluxBatterySC,
    batterySCCapacity,
    fcBatteryCapacity,
    fluxImportCapacity,
    peakExportCapacity,
    peakDemandAfterSC,
    dayDemandAfterSC,
    fluxDemandAfterSC,
    fluxExportCostToCharge,
    fluxDemandCostToCharge,
    peakDemandSavings,
    dayDemandSavings,
    fluxDemandSavings,
    peakExportBenefit,
    residualExportBenefit,
    solarBenefit,
    batterySelfConsumptionBenefit,
    forceChargeBenefit,
    exportBenefit,
    cappedExportKwh,
    exportKwh,
    unmetPeakKwh,
    unmetDayKwh,
    unmetFluxKwh,
    billPreInstall,
    billPostInstall,
    annualSaving,
  }
}

export default function EPVSCalculator({
  appointment,
  onCalculationChange = null,
  onCalculationSaved = null,
  onRegisterSave = null,
  permissionLevel = 1,
  dealId = null,
  initialCalculation = null,
}) {
  const [loadingFluxRates, setLoadingFluxRates] = useState(false)
  const [fluxRateError, setFluxRateError] = useState("")
  const [savingCalculation, setSavingCalculation] = useState(false)
  const saveCalculationRef = useRef(null)
  const saveInFlightRef = useRef(false)
  const [saveMessage, setSaveMessage] = useState("")
  const [saveError, setSaveError] = useState("")
  const [financeProducts, setFinanceProducts] = useState([])
  const [financeProductsLoading, setFinanceProductsLoading] = useState(false)

  useEffect(() => {
  let mounted = true

  async function loadFinanceProducts() {
    if (!supabase) return

    setFinanceProductsLoading(true)

    try {
      const { data, error } = await supabase
        .from("finance_products")
        .select(
          "id,internal_reference,sort_order,product,term,factor,apr,deferral_period,lender,portal,method,minimum_level"
        )
        .order("sort_order", {
          ascending: true,
        })

      if (error) throw error

      if (mounted) {
        setFinanceProducts(
          Array.isArray(data) ? data : []
        )
      }
    } catch (error) {
      console.error(
        "Error loading finance products:",
        error
      )

      if (mounted) {
        setFinanceProducts([])
      }
    } finally {
      if (mounted) {
        setFinanceProductsLoading(false)
      }
    }
  }

  loadFinanceProducts()

  return () => {
    mounted = false
  }
}, [])
  
  const appointmentInitial = useMemo(() => {
    const saved = (initialCalculation || appointment?.epvs_calculation)?.data || {}
    // CVF stores the customer's bill snapshot under data.currentEnergy.
    // Hydrate the calculator's existing flat input fields from that object
    // so the energy form is populated when a deal is reopened or refreshed.
    const currentEnergy = saved?.currentEnergy || {}
    const annualConsumption =
      currentEnergy.annualConsumption ?? saved.annualConsumption ?? ""
    const importRate = currentEnergy.importRate ?? saved.importRate ?? ""
    const exportRate = currentEnergy.exportRate ?? saved.exportRate ?? ""
    const standingCharge =
      currentEnergy.standingCharge ?? saved.standingCharge ?? ""
    const existingSolar =
      currentEnergy.existingSolar ?? saved.existingSolar ?? false
    const existingGeneration =
      currentEnergy.existingGeneration ?? saved.existingGeneration ?? 0
    const existingSolarSelfConsumption =
      currentEnergy.existingSolarSelfConsumption ??
      saved.existingSolarSelfConsumption ??
      50
    const openSolar = saved?.openSolar
    const openSolarArrays =
      openSolar && Array.isArray(openSolar.arrays)
        ? openSolar.arrays
        : []

    // The editable EPVS arrays are canonical. openSolar.arrays is an
    // import snapshot and can become stale when an array is subsequently
    // edited in the calculator.
    const sourceArrays =
      Array.isArray(saved.arrays) && saved.arrays.length > 0
        ? saved.arrays
        : openSolarArrays.length > 0
          ? openSolarArrays
          : initial.arrays

    const sixArrays = Array.from({ length: 6 }, (_, index) => {
      const savedArray = sourceArrays[index]
      if (!savedArray) return createArray()

      return {
        ...createArray(),
        panelWattage: Number(savedArray.panelWattage || 0),
        panelCount: Number(savedArray.panelCount || 0),
        orientation: Number(savedArray.orientation || 0),
        pitch: Number(savedArray.pitch || 0),
        irradiance: Number(savedArray.irradiance || 0),
        shading: Number(savedArray.shading ?? 1),
      }
    })

    const importedPanel = openSolar?.hardware?.panels?.[0]
    const importedBattery = openSolar?.hardware?.batteries?.[0]
    const importedInverter = openSolar?.hardware?.inverters?.[0]
    const importedEvCharger = openSolar?.hardware?.evChargers?.[0]

    return {
      ...initial,
      ...saved,
      annualConsumption,
      importRate:
        importRate === "" || importRate == null
          ? ""
          : Math.min(
              IMPORT_RATE_CAP_PENCE,
              Math.max(0, Number(importRate) || 0)
            ),
      exportRate,
      standingCharge,
      existingSolar,
      existingGeneration,
      existingSolarSelfConsumption,
      arrays: sixArrays,
      ...(openSolarArrays.length > 0
        ? {
            openSolar,
            numberOfArrays: openSolarArrays.length,
          }
        : {}),
      ...(importedPanel
        ? {
            panelModel: importedPanel.model || "",
            panelManufacturer: importedPanel.manufacturer || "",
            panelQuantity: Number(importedPanel.quantity || 1),
            panelWattage:
              Number(importedPanel.capacity || 0) ||
              Number(openSolarArrays[0]?.panelWattage || 0),
          }
        : {}),
      ...(importedBattery
        ? {
            batteryCapacity:
              Number(importedBattery.capacity || 0) *
              Math.max(1, Number(importedBattery.quantity || 1)),
            batteryModel: importedBattery.model || "",
            batteryManufacturer: importedBattery.manufacturer || "",
            batteryQuantity: Number(importedBattery.quantity || 1),
          }
        : {}),
      ...(importedInverter
        ? {
            inverterCapacity: Number(importedInverter.capacity || 0),
            inverterModel: importedInverter.model || "",
            inverterManufacturer: importedInverter.manufacturer || "",
            inverterQuantity: Number(importedInverter.quantity || 1),
          }
        : {}),
      ...(importedEvCharger
        ? {
            evChargerModel: importedEvCharger.model || "",
            evChargerManufacturer: importedEvCharger.manufacturer || "",
            evChargerQuantity: Number(importedEvCharger.quantity || 1),
            evChargerPowerKw: Number(importedEvCharger.capacity || 0),
          }
        : {}),
      solarDegradationYear1:
        Number(saved.solarDegradationYear1) > 0
          ? Number(saved.solarDegradationYear1)
          : initial.solarDegradationYear1,
      customerName: saved.customerName || appointment?.name || "",
      address: saved.address || appointment?.address || "",
      // The appointment record is authoritative; never reuse a postcode saved in an older EPVS calculation.
      postcode: appointment?.postcode || saved.postcode || "",
      // Admin fee is stored separately for the contract and is excluded from
      // all EPVS Year 1 and 30-year payment calculations.
      adminFee:
        appointment?.admin_fee_amount !== null &&
        appointment?.admin_fee_amount !== undefined &&
        String(appointment.admin_fee_amount).trim() !== ""
          ? Math.max(0, Number(appointment.admin_fee_amount) || 0)
          : 399,
    }
  }, [appointment, initialCalculation])

  const [data, setData] =
    useState(appointmentInitial)
  const [draftHydrated, setDraftHydrated] = useState(false)

  const migratedAppointmentRef = useRef("")

  useEffect(() => {
    setDraftHydrated(false)
    setData(appointmentInitial)
    setDraftHydrated(true)
  }, [appointmentInitial])

  // Only publish calculator state after the saved Updated EPVS has hydrated.
  // Thereafter every keystroke is sent to the parent for the live comparison.
  useEffect(() => {
    if (!draftHydrated) return
    onCalculationChange?.(data)
  }, [data, draftHydrated, onCalculationChange])

  // Keep the EPVS display in sync when OpenSolar saves a design.
  // OpenSolar now writes directly into the existing EPVS calculator structure
  // (arrays, panel/battery/inverter fields), so the refresh watches those
  // fields rather than a separate data.openSolar object.
  useEffect(() => {
    if (dealId) return
    const appointmentRowId = String(appointment?.appointment_row_id || "").trim()
    if (!appointmentRowId || !supabase) return

    let channel
    let lastFingerprint = ""

    const fingerprint = (epvsCalculation) => {
      const saved = epvsCalculation?.data
      if (!saved || typeof saved !== "object") return "__empty__"

      return JSON.stringify({
        arrays: saved.arrays || [],
        numberOfArrays: saved.numberOfArrays || 0,
        panelModel: saved.panelModel || "",
        panelManufacturer: saved.panelManufacturer || "",
        panelQuantity: saved.panelQuantity || 0,
        panelWattage: saved.panelWattage || 0,
        batteryCapacity: saved.batteryCapacity || 0,
        batteryModel: saved.batteryModel || "",
        batteryManufacturer: saved.batteryManufacturer || "",
        batteryQuantity: saved.batteryQuantity || 0,
        inverterCapacity: saved.inverterCapacity || 0,
        inverterModel: saved.inverterModel || "",
        inverterManufacturer: saved.inverterManufacturer || "",
        inverterQuantity: saved.inverterQuantity || 0,
        openSolar: saved.openSolar || null,
      })
    }

    const applySavedCalculation = (epvsCalculation) => {
      const saved = epvsCalculation?.data

      // A deleted/null EPVS calculation must clear the calculator state too.
      // Previously the realtime/polling refresh ignored null values, leaving
      // the last saved array design visible in the UI.
      if (!saved || typeof saved !== "object") {
        setData({
          ...initial,
          customerName: appointment?.name || "",
          address: appointment?.address || "",
          postcode: appointment?.postcode || "",
        })
        return
      }

      const openSolar = saved?.openSolar
      const openSolarArrays =
        openSolar && Array.isArray(openSolar.arrays)
          ? openSolar.arrays
          : []

      const importedPanel = openSolar?.hardware?.panels?.[0]
      const importedBattery = openSolar?.hardware?.batteries?.[0]
      const importedInverter = openSolar?.hardware?.inverters?.[0]
      const importedEvCharger = openSolar?.hardware?.evChargers?.[0]

      setData((current) => ({
        ...current,
        ...saved,
        arrays: Array.from({ length: 6 }, (_, index) => {
          // Prefer the latest editable EPVS array over the historical
          // OpenSolar import snapshot.
          const savedArray =
            saved.arrays?.[index] || openSolarArrays[index]
          return savedArray
            ? {
                ...createArray(),
                panelWattage: Number(savedArray.panelWattage || 0),
                panelCount: Number(savedArray.panelCount || 0),
                orientation: Number(savedArray.orientation || 0),
                pitch: Number(savedArray.pitch || 0),
                irradiance: Number(savedArray.irradiance || 0),
                shading: Number(savedArray.shading ?? 1),
              }
            : createArray()
        }),
        ...(openSolarArrays.length > 0
          ? { numberOfArrays: openSolarArrays.length }
          : {}),
        ...(importedPanel
          ? {
              panelModel: importedPanel.model || "",
              panelManufacturer: importedPanel.manufacturer || "",
              panelQuantity: Number(importedPanel.quantity || 1),
              panelWattage:
                Number(importedPanel.capacity || 0) ||
                Number(openSolarArrays[0]?.panelWattage || 0),
            }
          : {}),
        ...(importedBattery
          ? {
              batteryCapacity:
                Number(importedBattery.capacity || 0) *
                Math.max(1, Number(importedBattery.quantity || 1)),
              batteryModel: importedBattery.model || "",
              batteryManufacturer: importedBattery.manufacturer || "",
              batteryQuantity: Number(importedBattery.quantity || 1),
            }
          : {}),
        ...(importedInverter
          ? {
              inverterCapacity: Number(importedInverter.capacity || 0),
              inverterModel: importedInverter.model || "",
              inverterManufacturer: importedInverter.manufacturer || "",
              inverterQuantity: Number(importedInverter.quantity || 1),
            }
          : {}),
        ...(importedEvCharger
          ? {
              evChargerModel: importedEvCharger.model || "",
              evChargerManufacturer: importedEvCharger.manufacturer || "",
              evChargerQuantity: Number(importedEvCharger.quantity || 1),
              evChargerPowerKw: Number(importedEvCharger.capacity || 0),
            }
          : {}),
      }))
    }

    lastFingerprint = fingerprint(appointment?.epvs_calculation)

    const refreshFromDatabase = async () => {
      const { data: latest, error } = await supabase
        .from("appointments")
        .select("epvs_calculation")
        .eq("appointment_row_id", appointmentRowId)
        .maybeSingle()

      if (error) return

      const nextFingerprint = fingerprint(latest?.epvs_calculation)
      if (nextFingerprint !== lastFingerprint) {
        lastFingerprint = nextFingerprint
        applySavedCalculation(latest?.epvs_calculation)
      }
    }

    refreshFromDatabase()
    const pollTimer = window.setInterval(refreshFromDatabase, 5000)

    channel = supabase
      .channel(`epvs-open-solar-${appointmentRowId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "appointments",
          filter: `appointment_row_id=eq.${appointmentRowId}`,
        },
        (payload) => {
          const nextFingerprint = fingerprint(payload?.new?.epvs_calculation)
          if (nextFingerprint !== lastFingerprint) {
            lastFingerprint = nextFingerprint
            applySavedCalculation(payload?.new?.epvs_calculation)
          }
        }
      )
      .subscribe()

    return () => {
      window.clearInterval(pollTimer)
      if (channel) supabase.removeChannel(channel)
    }
  }, [appointment?.appointment_row_id, dealId])

  const update = (key, value) => {
    setData((current) => ({
      ...current,
      [key]: value,
    }))
  }
  
  const eligibleFinanceProducts = financeProducts.filter((financeProduct) => {
  // Cash is a payment method, not a finance product. Some rows in the
  // finance_products table are labelled Cash, so exclude them here to avoid
  // rendering a second Cash option that is handled as Finance by its ID.
  const lender = String(financeProduct.lender || "").trim().toLowerCase()
  const method = String(financeProduct.method || "").trim().toLowerCase()
  if (lender === "cash" || method === "cash") return false
  if (Number(financeProduct.minimum_level || 1) > Number(permissionLevel || 1)) return false

  // Deal-view CVFs receive the deal record, which may expose the
  // product as "Solar" rather than the appointment's job_type field.
  // Fall back to product so eligible finance options are still available.
  const jobType = String(
    appointment?.job_type || appointment?.product || data?.jobType || ""
  )
    .trim()
    .toLowerCase()

  if (!jobType) return false

  const products = String(financeProduct.product || "")
    .split(",")
    .map((product) => product.trim().toLowerCase())
    .filter(Boolean)

  return products.includes(jobType)
})
  

  const getCurrentFluxRates = async () => {
    const postcode = String(data.postcode || "").trim()

    if (!postcode) {
      setFluxRateError("Enter the customer postcode first.")
      return
    }

    setLoadingFluxRates(true)
    setFluxRateError("")

    try {
      const response = await fetch("/api/octopus-flux", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ postcode }),
      })

      const payload = await response.json()

      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error || "Unable to retrieve Octopus Flux rates.")
      }

      const retrievedAt = payload.retrievedAt || new Date().toISOString()

      const rates = {
        tariff: "Standard Flux",
        // The API returns dayImport/offPeakImport/peakImport,
        // while the calculator stores them as fluxDayImport/fluxImport/fluxPeakImport.
        fluxDayImport: Number(payload.rates?.dayImport ?? 0),
        fluxDayExport: Number(payload.rates?.dayExport ?? 0),
        fluxImport: Number(payload.rates?.offPeakImport ?? 0),
        fluxExport: Number(payload.rates?.offPeakExport ?? 0),
        fluxPeakImport: Number(payload.rates?.peakImport ?? 0),
        fluxPeakExport: Number(payload.rates?.peakExport ?? 0),
        fluxStandingCharge: Number(payload.rates?.standingCharge ?? 0),
        fluxRatesRetrievedAt: retrievedAt,
        fluxGsp: payload.gspGroupId || "",
        fluxImportTariffCode: payload.tariff?.import || "",
        fluxExportTariffCode: payload.tariff?.export || "",
      }

      setData((current) => ({
        ...current,
        ...rates,
      }))

      // Persist the retrieved Octopus rates immediately. This is separate
      // from "Save payment & calculation", so Get current rates always
      // records the retrieved rates against this appointment.
      const appointmentRowId = appointment?.appointment_row_id

      if (!dealId && appointmentRowId && supabase) {
        const existingCalculation = appointment?.epvs_calculation || {}
        const existingData = existingCalculation?.data || {}

        const savedPayload = {
          ...existingCalculation,
          version: existingCalculation?.version || 1,
          savedAt: new Date().toISOString(),
          data: {
            ...existingData,
            ...rates,
          },
        }

        const { error: saveError } = await supabase
          .from("appointments")
          .update({ epvs_calculation: savedPayload })
          .eq("appointment_row_id", appointmentRowId)

        if (saveError) throw saveError
      }
    } catch (error) {
      console.error("Flux rate lookup failed", error)
      setFluxRateError(error?.message || "Unable to retrieve Octopus Flux rates.")
    } finally {
      setLoadingFluxRates(false)
    }
  }

  const [openSolarSavePending, setOpenSolarSavePending] = useState(false)

  // The OpenSolar system image is persisted inside the same EPVS JSON
  // structure as the rest of the OpenSolar response. Read it directly from
  // the appointment rather than maintaining a separate image state.
  const openSolarImageUrl = String(
    appointment?.epvs_calculation?.data?.openSolar?.imageUrl ||
    data?.openSolar?.imageUrl ||
    ""
  ).trim()

  const handleOpenSolarDesignLoaded = (payload) => {
    const imported = Array.isArray(payload?.arrays) ? payload.arrays : []
    if (!imported.length) {
      setFluxRateError("OpenSolar did not return any array/module groups for this project.")
      return
    }

    setFluxRateError(
      payload?.truncated
        ? "OpenSolar returned more than 6 arrays. The calculator can display the first 6."
        : ""
    )

    const importedArrays = [0, 1, 2, 3, 4, 5].map((index) => {
      const importedArray = imported[index]
      if (!importedArray) return createArray()
      return {
        ...createArray(),
        panelCount: Number(importedArray.panelCount || 0),
        panelWattage: Number(importedArray.panelWattage || 0),
        orientation: Number(importedArray.orientation || 0),
        pitch: Number(importedArray.pitch || 0),
        irradiance: Number(importedArray.irradiance || 0),
        shading: Number(importedArray.shading ?? 1),
      }
    })

    const openSolarRecord = {
      ...payload,
      importedAt: new Date().toISOString(),
      imageUrl: String(payload?.systemImageUrl || payload?.imageUrl || ""),
      arrays: imported,
    }

    const importedPanel = payload?.hardware?.panels?.[0]
    const importedBattery = payload?.hardware?.batteries?.[0]
    const importedInverter = payload?.hardware?.inverters?.[0]
    const importedEvCharger = payload?.hardware?.evChargers?.[0]

    setData((current) => ({
      ...current,
      arrays: importedArrays,
      numberOfArrays: imported.length,
      openSolar: openSolarRecord,

      // OpenSolar is the source of truth for proposed hardware.
      // Feed its capacities directly into the EPVS calculation inputs.
      ...(importedPanel
        ? {
            panelModel: importedPanel.model || "",
            panelManufacturer: importedPanel.manufacturer || "",
            panelQuantity: Number(importedPanel.quantity || 1),
            panelWattage: Number(importedPanel.capacity || 0),
          }
        : {}),
      ...(importedBattery
        ? {
            batteryCapacity:
              Number(importedBattery.capacity || 0) *
              Math.max(1, Number(importedBattery.quantity || 1)),
            batteryModel: importedBattery.model || "",
            batteryManufacturer: importedBattery.manufacturer || "",
            batteryQuantity: Number(importedBattery.quantity || 1),
          }
        : {}),
      ...(importedInverter
        ? {
            inverterCapacity: Number(importedInverter.capacity || 0),
            inverterModel: importedInverter.model || "",
            inverterManufacturer: importedInverter.manufacturer || "",
            inverterQuantity: Number(importedInverter.quantity || 1),
          }
        : {}),
      ...(importedEvCharger
        ? {
            evChargerModel: importedEvCharger.model || "",
            evChargerManufacturer: importedEvCharger.manufacturer || "",
            evChargerQuantity: Number(importedEvCharger.quantity || 1),
            evChargerPowerKw: Number(importedEvCharger.capacity || 0),
          }
        : {}),
    }))

    // Save only after React has recalculated results and the 30-year projection.
    // This prevents the OpenSolar import from overwriting epvs_calculation with
    // stale/null results or projection data.
    setOpenSolarSavePending(true)
  }

  const updateArray = (
    index,
    key,
    value
  ) => {
    setData((current) => {
      const arrays = [...current.arrays]

      arrays[index] = {
        ...arrays[index],
        [key]: value,
      }

      return {
        ...current,
        arrays,
      }
    })
  }

  /*
   * =========================================================
   * CALCULATIONS
   * =========================================================
   */

  const results = useMemo(() => {
    const numberOfArrays = data.arrays
      .slice(0, 6)
      .filter((array) => Number(array.panelCount || 0) > 0)
      .length

    const activeArrays = data.arrays.slice(0, 6)

    const calculatedArrays = activeArrays.map((array, index) => {
      const panelWattage = Number(array.panelWattage || 0)
      const panelCount = Number(array.panelCount || 0)
      const irradiance = Number(array.irradiance || 0)
      const shading = Number(array.shading || 0)
      const systemSize = (panelWattage * panelCount) / 1000
      const generation = systemSize * irradiance * shading

      return {
        ...array,
        arrayNumber: index + 1,
        systemSize,
        generation,
      }
    })

    const systemSize = calculatedArrays.reduce(
      (total, array) => total + array.systemSize,
      0
    )
    const generation = calculatedArrays.reduce(
      (total, array) => total + array.generation,
      0
    )

    const sapZone = getSapZone(data.postcode)

    const model = calculateStandardFluxYear({
      generation,
      annualConsumption: Number(data.annualConsumption || 0),
      inverterCapacity: Number(data.inverterCapacity || 0),
      inverterEuEfficiency: Number(data.inverterEuEfficiency || 0),
      batteryCapacity: Number(data.batteryCapacity || 0),
      batteryDoD: Number(data.batteryDoD || 0),
      batteryRTE: Number(data.batteryRTE || 0),
      currentImportPence: Number(data.importRate || 0),
      currentExportPence: Number(data.exportRate || 0),
      currentStandingPence: Number(data.standingCharge || 0),
      fluxDayImport: Number(data.fluxDayImport || 0),
      fluxDayExport: Number(data.fluxDayExport || 0),
      fluxImport: Number(data.fluxImport || 0),
      fluxExport: Number(data.fluxExport || 0),
      fluxPeakImport: Number(data.fluxPeakImport || 0),
      fluxPeakExport: Number(data.fluxPeakExport || 0),
      fluxStandingCharge: Number(data.fluxStandingCharge || 0),
      sunshineHours: sapZone?.sunshine ?? 0,
      existingGeneration: data.existingSolar
        ? Number(data.existingGeneration || 0)
        : 0,
      existingSolarSelfConsumption: data.existingSolar
        ? Number(data.existingSolarSelfConsumption || 0)
        : 0,
    })

    const financeAmount =
      data.paymentMethod === "Finance"
        ? Math.max(
            0,
            Number(data.systemCost || 0) - Number(data.deposit || 0)
          )
        : 0
    const months = Number(data.financeTerm || 0) * 12
    const monthlyPayment = monthlyPaymentForYear(data)
    const totalContractValue =
      data.paymentMethod === "Finance"
        ? Number(data.deposit || 0) + monthlyPayment * months
        : Number(data.systemCost || 0)

    return {
      numberOfArrays,
      arrays: calculatedArrays,
      systemSize,
      generation,
      solarSelfConsumption: model.cappedSolarSC,
      batteryContribution: model.cappedBatterySC,
      forceChargeKwh: model.peakExportCapacity,
      exportKwh: model.exportKwh,
      gridReduction:
        model.cappedSolarSC +
        model.cappedBatterySC +
        model.peakDemandAfterSC +
        model.dayDemandAfterSC +
        model.fluxDemandAfterSC,
      solarBenefit: model.solarBenefit,
      batterySelfConsumptionBenefit: model.batterySelfConsumptionBenefit,
      forceChargeBenefit: model.forceChargeBenefit,
      exportBenefit: model.exportBenefit,
      annualSaving: model.annualSaving,
      monthlyPayment,
      financeAmount,
      totalContractValue,
      simplePayback:
        model.annualSaving > 0
          ? totalContractValue / model.annualSaving
          : null,
      billPreInstall: model.billPreInstall,
      billPostInstall: model.billPostInstall,
      model,
      sapZone,
      profile: model.profile,
    }
  }, [data])

  const thirtyYearProjection = useMemo(() => {
    const systemCost = Number(data.systemCost || 0)
    const deposit = Number(data.deposit || 0)
    // EPVS panel degradation:
    // Year 1 uses the first-year manufacturer degradation figure.
    // Years 2+ use the ongoing annual degradation figure.
    const panelDegradationYear1 = Math.max(
      0,
      Number(
        Number(data.solarDegradationYear1) > 0
          ? data.solarDegradationYear1
          : initial.solarDegradationYear1
      ) / 100
    )
    const panelDegradationYears2Plus = Math.max(
      0,
      Number(data.solarDegradation || 0) / 100
    )
    const panelWarrantyYears = Math.max(1, Number(data.solarWarrantyYears || 30))
    const batteryDegradation = Math.max(0, Number(data.batteryDegradation || 0) / 100)
    const batteryWarrantyYears = Math.max(1, Number(data.batteryWarrantyYears || 10))

    const inflationScenarios = [
      { key: "noInflation", label: "0% inflation", rate: 0 },
      { key: "midpointInflation", label: "3.8% inflation", rate: 0.038 },
      { key: "averageInflation", label: "7.6% inflation", rate: 0.076 },
    ]

    const buildScenario = (inflationRate) => {
      const rows = []
      let cumulativePosition = 0

      for (let year = 1; year <= 30 && year <= panelWarrantyYears; year++) {
        // Year 1 is the undegraded/base generation.
        // The first-year degradation is applied between Years 1 and 2.
        // Years 2+ then use the ongoing annual degradation rate.
        const solarFactor =
          year === 1
            ? 1
            : (1 - panelDegradationYear1) *
              Math.pow(
                1 - panelDegradationYears2Plus,
                year - 2
              )
        const generation = Number(results.generation || 0) * solarFactor

        const existingGeneration = data.existingSolar
          ? Number(data.existingGeneration || 0) * Math.pow(1 - 0.00925, year - 1)
          : 0

        const batteryYear = (year - 1) % batteryWarrantyYears
        const batteryFactor = Math.max(0, 1 - batteryDegradation * batteryYear)
        const batteryCapacity = Number(data.batteryCapacity || 0) * batteryFactor

        const inflationMultiplier = Math.pow(1 + inflationRate, year - 1)

        const currentImportPence = Number(data.importRate || 0) * inflationMultiplier
        const currentExportPence = Number(data.exportRate || 0)
        const fluxDayImport = Number(data.fluxDayImport || 0) * inflationMultiplier
        const fluxDayExport = Number(data.fluxDayExport || 0) * inflationMultiplier
        const fluxImport = Number(data.fluxImport || 0) * inflationMultiplier
        const fluxExport = Number(data.fluxExport || 0) * inflationMultiplier
        const fluxPeakImport = Number(data.fluxPeakImport || 0) * inflationMultiplier
        const fluxPeakExport = Number(data.fluxPeakExport || 0) * inflationMultiplier

        const yearModel = calculateStandardFluxYear({
          generation,
          annualConsumption: Number(data.annualConsumption || 0),
          inverterCapacity: Number(data.inverterCapacity || 0),
          inverterEuEfficiency: Number(data.inverterEuEfficiency || 0),
          batteryCapacity,
          batteryDoD: Number(data.batteryDoD || 0),
          batteryRTE: Number(data.batteryRTE || 0),
          currentImportPence,
          currentExportPence,
          currentStandingPence: Number(data.standingCharge || 0) * inflationMultiplier,
          fluxDayImport,
          fluxDayExport,
          fluxImport,
          fluxExport,
          fluxPeakImport,
          fluxPeakExport,
          fluxStandingCharge: Number(data.fluxStandingCharge || 0) * inflationMultiplier,
          sunshineHours: getSapZone(data.postcode)?.sunshine ?? 0,
          existingGeneration,
          existingSolarSelfConsumption: data.existingSolar
            ? Number(data.existingSolarSelfConsumption || 0)
            : 0,
        })

        const paymentMethod = String(data.paymentMethod || "").trim().toLowerCase()
        const systemCostValue = Math.max(0, Number(data.systemCost) || 0)
        const isCashPayment = paymentMethod === "cash"
        // EPVS Year 1 payments exclude the separate contract admin fee.
        // Cash records the system cost once; finance records annual instalments
        // during the finance term plus the deposit in Year 1.
        const yearlyPayment = isCashPayment
          ? (year === 1 ? systemCostValue : 0)
          : (
              !isCashPayment && year <= Number(data.financeTerm || 0)
                ? monthlyPaymentForYear(data) * 12
                : 0
            ) + (year === 1 ? deposit : 0)

        const netAnnualBenefit = yearModel.annualSaving - yearlyPayment
        cumulativePosition += netAnnualBenefit

        rows.push({
          year,
          generation,
          // Keep the individual EPVS benefit values together with the row so
          // the breakdown component can display the exact year-model outputs.
          model: yearModel,
          solar: yearModel.solarBenefit,
          battery:
            yearModel.batterySelfConsumptionBenefit +
            yearModel.forceChargeBenefit,
          exportKwh: yearModel.exportKwh,
          exportBenefit: yearModel.exportBenefit,
          solarBenefit: yearModel.solarBenefit,
          batteryBenefit:
            yearModel.batterySelfConsumptionBenefit +
            yearModel.forceChargeBenefit,
          batterySelfConsumptionBenefit: yearModel.batterySelfConsumptionBenefit,
          forceChargeBenefit: yearModel.forceChargeBenefit,
          annualBenefit: yearModel.annualSaving,
          annualSaving: yearModel.annualSaving,
          yearlyPayment: -yearlyPayment,
          payment: yearlyPayment,
          netAnnualBenefit,
          cumulativePosition,
          billPreInstall: yearModel.billPreInstall,
          billPostInstall: yearModel.billPostInstall,
          solarSelfConsumptionKwh: yearModel.cappedSolarSC,
          batterySelfConsumptionKwh: yearModel.cappedBatterySC,
          peakSolarSC: yearModel.peakSolarSC,
          daySolarSC: yearModel.daySolarSC,
          peakBatterySC: yearModel.peakBatterySC,
          dayBatterySC: yearModel.dayBatterySC,
          fluxBatterySC: yearModel.fluxBatterySC,
          peakDemandAfterSC: yearModel.peakDemandAfterSC,
          dayDemandAfterSC: yearModel.dayDemandAfterSC,
          fluxDemandAfterSC: yearModel.fluxDemandAfterSC,
          peakExportCapacity: yearModel.peakExportCapacity,
          fluxImportCapacity: yearModel.fluxImportCapacity,
          importRateYear: currentImportPence,
          fluxDayImportYear: fluxDayImport,
          fluxImportYear: fluxImport,
          fluxPeakImportYear: fluxPeakImport,
          exportRateYear: fluxDayExport,
          fluxDayExportYear: fluxDayExport,
          billSaving: yearModel.annualSaving,
        })
      }

      const totals = rows.reduce(
        (total, row) => {
          total.generation += row.generation
          total.solar += row.solar
          total.battery += row.battery
          total.exportKwh += row.exportKwh
          total.solarBenefit += row.solarBenefit
          total.batteryBenefit += row.batteryBenefit
          total.forceChargeBenefit += row.forceChargeBenefit
          total.exportBenefit += row.exportBenefit
          total.annualBenefit += row.annualBenefit
          total.yearlyPayment += row.yearlyPayment
          total.payment += row.payment
          total.netAnnualBenefit += row.netAnnualBenefit
          total.billPreInstall += row.billPreInstall
          total.billPostInstall += row.billPostInstall
          return total
        },
        {
          generation: 0,
          solar: 0,
          battery: 0,
          exportKwh: 0,
          solarBenefit: 0,
          batteryBenefit: 0,
          forceChargeBenefit: 0,
          exportBenefit: 0,
          annualBenefit: 0,
          yearlyPayment: 0,
          payment: 0,
          netAnnualBenefit: 0,
          billPreInstall: 0,
          billPostInstall: 0,
        }
      )

      const paybackRow = rows.find((row) => row.cumulativePosition >= 0)

      return {
        inflationRate,
        rows,
        totals,
        paybackPeriod: paybackRow?.year || null,
        totalNetSavings: totals.netAnnualBenefit,
        finalNetPosition: rows[rows.length - 1]?.cumulativePosition || 0,
        totalNetReturn: totals.netAnnualBenefit,
        totalContractValue:
          data.paymentMethod === "Finance"
            ? Number(data.deposit || 0) +
              monthlyPaymentForYear(data) *
                Number(data.financeTerm || 0) *
                12
            : systemCost,
      }
    }

    const scenarios = {}
    inflationScenarios.forEach((scenario) => {
      scenarios[scenario.key] = buildScenario(scenario.rate)
    })

    return {
      inflationScenarios,
      scenarios,
    }
  }, [data, results])

  // Legacy degradation defaults are applied in memory. Do not write the
  // entire EPVS payload from this migration effect: it can race an OpenSolar
  // import and overwrite the newly imported canonical arrays.

  useEffect(() => {
    if (!openSolarSavePending) return

    const appointmentRowId = appointment?.appointment_row_id
    if (dealId) {
      let cancelled = false
      const saveDealCalculation = async () => {
        try {
          const payload = { version: 1, savedAt: new Date().toISOString(), data, results, thirtyYearProjection }
          const { data: savedRows, error } = await supabase.from("deals").update({ updated_epvs_calculation: payload }).eq("id", dealId).select("id")
          if (error) throw error
          if (!Array.isArray(savedRows) || savedRows.length !== 1) throw new Error("The deal calculation was not saved.")
          if (!cancelled) setOpenSolarSavePending(false)
        } catch (error) {
          console.error("CVF OpenSolar calculation could not be saved:", error)
          if (!cancelled) { setFluxRateError(error?.message || "OpenSolar design loaded, but the updated CVF calculation could not be saved."); setOpenSolarSavePending(false) }
        }
      }
      saveDealCalculation()
      return () => { cancelled = true }
    }
    if (!appointmentRowId || !supabase) {
      setOpenSolarSavePending(false)
      return
    }

    let cancelled = false

    const saveImportedCalculation = async () => {
      try {
        const payload = {
          version: 1,
          savedAt: new Date().toISOString(),
          data,
          results,
          thirtyYearProjection,
        }

        const { error } = await supabase
          .from("appointments")
          .update({ epvs_calculation: payload })
          .eq("appointment_row_id", appointmentRowId)

        if (error) throw error

        if (!cancelled) {
          setOpenSolarSavePending(false)
        }
      } catch (error) {
        console.error("OpenSolar calculation could not be saved:", error)
        if (!cancelled) {
          setFluxRateError(
            "OpenSolar design loaded, but the complete EPVS calculation could not be saved."
          )
          setOpenSolarSavePending(false)
        }
      }
    }

    saveImportedCalculation()

    return () => {
      cancelled = true
    }
  }, [
    openSolarSavePending,
    appointment,
    data,
    results,
    thirtyYearProjection,
  ])

  /*
   * =========================================================
   * SEND CALCULATION TO APPOINTMENT DETAIL
   * =========================================================
   */

  useEffect(() => {
    onCalculationChange?.({
      data,
      results,
      thirtyYearProjection,
    })
  }, [
    data,
    results,
    thirtyYearProjection,
    onCalculationChange,
  ])

  const saveCalculation = async () => {
    // A ref prevents rapid repeat clicks before React has rendered the disabled state.
    if (saveInFlightRef.current) return

    if (!getSapZone(data.postcode)) {
      setSaveError("This postcode is not included in the approved SAP postcode table. Check the postcode before saving the EPVS calculation.")
      return
    }

    if (!hasRequiredEnergyInputs) {
      setSaveError(
        "Please enter annual electricity consumption, current import rate, current export rate and current standing charge before saving the calculation."
      )
      return
    }

    const appointmentRowId = String(appointment?.appointment_row_id || "").trim()

    if (!dealId && !appointmentRowId) {
      setSaveError("This appointment does not have an appointment ID, so the calculation cannot be saved.")
      return
    }

    if (!supabase) {
      setSaveError("The database connection is unavailable. Please refresh and try again.")
      return
    }

    saveInFlightRef.current = true
    setSavingCalculation(true)
    setSaveMessage("")
    setSaveError("")

    try {
      const payload = {
        version: 1,
        savedAt: new Date().toISOString(),
        data: {
          ...data,
          // Keep the customer's existing bill and PV details grouped in the
          // JSON so the deal view can render them without relying on form state.
          // The flat fields remain for compatibility with EPVS calculations.
          currentEnergy: {
            annualConsumption: Number(data.annualConsumption || 0),
            importRate: Number(data.importRate || 0),
            exportRate: Number(data.exportRate || 0),
            standingCharge: Number(data.standingCharge || 0),
            existingSolar: Boolean(data.existingSolar),
            existingGeneration: data.existingSolar
              ? Number(data.existingGeneration || 0)
              : 0,
            existingSolarSelfConsumption: data.existingSolar
              ? Number(data.existingSolarSelfConsumption || 0)
              : 0,
          },
        },
        results,
        thirtyYearProjection,
      }

      // Request the updated row back so a zero-row update cannot be shown as saved.
      const { data: savedRows, error } = dealId
        ? await supabase.from("deals").update({ updated_epvs_calculation: payload }).eq("id", dealId).select("id")
        : await supabase.from("appointments").update({ epvs_calculation: payload }).eq("appointment_row_id", appointmentRowId).select("appointment_row_id")

      if (error) throw error
      if (!Array.isArray(savedRows) || savedRows.length !== 1) {
        throw new Error(dealId ? "The deal was not updated. Please refresh and try again." : "The appointment was not updated. Please refresh the appointment and try again.")
      }

      // Notify the parent with the exact persisted payload so the CVF
      // comparison refreshes from the saved Updated EPVS, not a stale snapshot.
      onCalculationSaved?.(payload)
      setSaveMessage(`Saved successfully at ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`)
    } catch (err) {
      console.error("Error saving EPVS calculation:", err)
      setSaveError(err?.message || "Unable to save EPVS calculation. Please try again.")
    } finally {
      saveInFlightRef.current = false
      setSavingCalculation(false)
    }
  }

  // Expose the same validated save operation to the CVF header action.
  // Keep the registered function stable while always invoking the latest closure.
  saveCalculationRef.current = saveCalculation
  useEffect(() => {
    if (!onRegisterSave) return undefined
    const triggerSave = () => saveCalculationRef.current?.()
    onRegisterSave(triggerSave)
    return () => onRegisterSave(null)
  }, [onRegisterSave])

  const missingRequiredEnergyInputs = [
    String(data.annualConsumption ?? "").trim() === "" ? "Annual electricity consumption" : null,
    String(data.importRate ?? "").trim() === "" ? "Current import rate" : null,
    String(data.exportRate ?? "").trim() === "" ? "Current export rate" : null,
    String(data.standingCharge ?? "").trim() === "" ? "Current standing charge" : null,
    !getSapZone(data.postcode) ? "A valid SAP postcode zone" : null,
  ].filter(Boolean)

  const hasRequiredEnergyInputs = missingRequiredEnergyInputs.length === 0

  const reset = () => {
    setData(appointmentInitial)
  }

  return (
    <section>
      <div style={styles.wrapper}>

        {/* =================================================
            CUSTOMER & ENERGY
            ================================================= */}

                  <Card
            title="Energy"
            subtitle="Electricity usage and existing solar PV."
          >
            <div
              style={{
                border: "1px solid #dbe3ec",
                borderRadius: 10,
                overflow: "hidden",
                background: "#ffffff",
              }}
            >
              {/* ELECTRICITY */}
              <div
                style={{
                  padding: "12px 14px",
                  background: "#f8fafc",
                  borderBottom: "1px solid #dbe3ec",
                  color: "#172554",
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                Electricity
              </div>

              <div style={{ padding: 14 }}>
                <div style={styles.grid}>
                  <Input
                    label="Annual electricity consumption (kWh)"
                    type="number"
                    value={data.annualConsumption}
                    onChange={(value) => update("annualConsumption", value)}
                    min={0}
                    inputStyle={
                      String(data.annualConsumption ?? "").trim() !== "" &&
                      Number.isFinite(Number(data.annualConsumption)) &&
                      Number(data.annualConsumption) < 1000
                        ? {
                            border: "1px solid #dc2626",
                            background: "#fef2f2",
                            color: "#b91c1c",
                            boxShadow: "0 0 0 1px rgba(220, 38, 38, 0.12)",
                          }
                        : undefined
                    }
                  />
                  <div>
                    <div
                      style={{
                        marginBottom: 4,
                        fontSize: 11,
                        color: "#64748b",
                        fontWeight: 600,
                      }}
                    >
                      Maximum value: 26.11p/kWh
                    </div>
                    <Input
                      label="Current import rate (p/kWh)"
                      type="number"
                      value={data.importRate}
                      onChange={(value) =>
                        update(
                          "importRate",
                          Math.min(
                            IMPORT_RATE_CAP_PENCE,
                            Math.max(0, Number(value) || 0)
                          )
                        )
                      }
                      min={0}
                      max={IMPORT_RATE_CAP_PENCE}
                      step={0.01}
                    />
                  </div>
                  <Input
                    label="Current export rate (p/kWh)"
                    type="number"
                    value={data.exportRate}
                    onChange={(value) => update("exportRate", value)}
                    min={0}
                    step={0.01}
                  />
                  <Input
                    label="Current standing charge (p/day)"
                    type="number"
                    value={data.standingCharge}
                    onChange={(value) => update("standingCharge", value)}
                    min={0}
                    step={0.01}
                  />
                </div>

                {!hasRequiredEnergyInputs && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: "8px 10px",
                      borderRadius: 7,
                      background: "#fffbeb",
                      border: "1px solid #fde68a",
                      fontSize: 11,
                      color: "#92400e",
                    }}
                  >
                    Enter all four electricity values before continuing to the calculation.
                  </div>
                )}
              </div>

              {/* EXISTING SOLAR */}
              <div
                style={{
                  padding: "12px 14px",
                  background: "#f8fafc",
                  borderTop: "1px solid #dbe3ec",
                  borderBottom: "1px solid #dbe3ec",
                  color: "#172554",
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                Existing solar PV
              </div>

              <div style={{ padding: 14 }}>
                <div style={styles.grid}>
                  <Toggle
                    label="Existing solar PV"
                    value={data.existingSolar}
                    onChange={(value) => update("existingSolar", value)}
                  />
                  {data.existingSolar && (
                    <Input
                      label="Existing annual generation (kWh)"
                      type="number"
                      value={data.existingGeneration}
                      onChange={(value) => update("existingGeneration", value)}
                      min={0}
                    />
                  )}
                  {data.existingSolar && (
                    <Input
                      label="Existing solar self-consumption (%)"
                      type="number"
                      value={data.existingSolarSelfConsumption}
                      onChange={(value) => update("existingSolarSelfConsumption", value)}
                      min={0}
                      max={100}
                      step={1}
                    />
                  )}
                </div>
              </div>
            </div>
          </Card>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: 12,
              marginTop: -4,
              marginBottom: 20,
              padding: "12px 0",
            }}
          >
            <div
              style={{
                marginRight: "auto",
                fontSize: 11,
                color: saveError ? "#b42318" : "#299d48",
                fontWeight: 600,
              }}
            >
              {saveError || saveMessage}
            </div>

            <button
              type="button"
              onClick={saveCalculation}
              disabled={savingCalculation || !hasRequiredEnergyInputs}
              style={{
                ...styles.primary,
                opacity: savingCalculation || !hasRequiredEnergyInputs ? 0.65 : 1,
                cursor: savingCalculation || !hasRequiredEnergyInputs ? "default" : "pointer",
              }}
            >
              {savingCalculation ? "Saving..." : "Save calculation"}
            </button>
          </div>

       {/* =================================================
    SOLAR PV
    ================================================= */}

<style>{`@media (max-width: 640px) { .epvs-opensolar-panel { flex-direction: column !important; align-items: stretch !important; gap: 10px !important; padding: 12px !important; } .epvs-arrays-table-wrap { display: none !important; } .epvs-arrays-mobile { display: block !important; } .epvs-design-actions { display: grid !important; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important; width: 100% !important; gap: 8px !important; } .epvs-design-actions > * { min-width: 0 !important; width: 100% !important; box-sizing: border-box !important; padding-left: 8px !important; padding-right: 8px !important; font-size: 11px !important; } }`}</style>
<Card
  title="Solar PV arrays"
  subtitle="Enter the EPVS information for each roof / array."
>

  <div
    className="epvs-opensolar-panel"
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 16,
      marginBottom: 16,
      padding: "14px 16px",
      border: "1px solid #dbe3ec",
      borderRadius: 10,
      background: "#f8fafc",
    }}
  >
    <div>
      <div style={{ fontSize: 13, fontWeight: 700, color: "#172554" }}>
        OpenSolar system design
      </div>
      <div style={{ marginTop: 3, fontSize: 11, color: "#64748b" }}>
        Pull the current array layout directly from OpenSolar.
      </div>
    </div>
    <OpenSolarDesignButton
      projectId={appointment?.open_solar_id}
      onDesignLoaded={handleOpenSolarDesignLoaded}
    />
  </div>

  <div
    style={{
      marginBottom: 16,
      border: "1px solid #e2e8f0",
      borderRadius: 12,
      overflow: "hidden",
      background: "#f8fafc",
    }}
  >
    <img
      src={openSolarImageUrl || "/opensolar-system-placeholder.svg"}
      alt={openSolarImageUrl ? "OpenSolar system design" : "OpenSolar system design placeholder"}
      style={{
        display: "block",
        width: "100%",
        maxHeight: 520,
        objectFit: "contain",
        background: "#f8fafc",
      }}
    />
  </div>

  {/* Compact read-only array summary for mobile */}
  <div className="epvs-arrays-mobile" style={{ display: "none", border: "1px solid #dbe3ec", borderRadius: 10, overflow: "hidden", marginBottom: 12 }}>
    {data.arrays.slice(0, 6).map((array, index) => ({ array, index })).filter(({ array }) => Number(array.panelCount || 0) > 0).map(({ array, index }) => {
      const calculated = results.arrays[index];
      const detailStyle = { minWidth: 0 };
      const labelStyle = { color: "#64748b", fontSize: 10, marginBottom: 2 };
      const valueStyle = { color: "#334155", fontSize: 12, fontWeight: 600, overflowWrap: "anywhere" };
      return (
        <div key={index} style={{ padding: "10px 12px", borderBottom: "1px solid #e2e8f0", background: "#fff" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 9 }}>
            <strong style={{ color: "#172554", fontSize: 13 }}>Array {index + 1} · {Number(array.panelCount || 0)} panels</strong>
            <strong style={{ color: "#26783a", fontSize: 12, whiteSpace: "nowrap" }}>{Number(calculated?.systemSize || 0).toFixed(2)} kWp</strong>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px 10px" }}>
            <div style={detailStyle}><div style={labelStyle}>Panel Wp</div><div style={valueStyle}>{Number(array.panelWattage || 0)}</div></div>
            <div style={detailStyle}><div style={labelStyle}>Orientation</div><div style={valueStyle}>{array.orientation ?? 0}°</div></div>
            <div style={detailStyle}><div style={labelStyle}>Pitch</div><div style={valueStyle}>{array.pitch ?? 0}°</div></div>
            <div style={detailStyle}><div style={labelStyle}>Irradiance / Kk</div><div style={valueStyle}>{Number(array.irradiance || 0).toLocaleString("en-GB")}</div></div>
            <div style={detailStyle}><div style={labelStyle}>Shade SF</div><div style={valueStyle}>{Number(array.shading || 0).toFixed(3)}</div></div>
            <div style={detailStyle}><div style={labelStyle}>Generation</div><div style={{ ...valueStyle, color: "#26783a" }}>{Math.round(calculated?.generation || 0).toLocaleString("en-GB")} kWh</div></div>
          </div>
        </div>
      );
    })}
    {(() => {
      const populated = results.arrays.filter((array) => Number(array.panelCount || 0) > 0);
      const panels = populated.reduce((sum, array) => sum + Number(array.panelCount || 0), 0);
      const size = populated.reduce((sum, array) => sum + Number(array.systemSize || 0), 0);
      const generation = populated.reduce((sum, array) => sum + Number(array.generation || 0), 0);
      return <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "10px 12px", background: "#f0fdf4", color: "#26783a", fontSize: 12 }}><div><strong>Total</strong><div style={{ color: "#4d7047", fontSize: 10 }}>{results.numberOfArrays} arrays · {panels} panels</div></div><div style={{ textAlign: "right", fontWeight: 700 }}>{size.toFixed(2)} kWp<div>{Math.round(generation).toLocaleString("en-GB")} kWh</div></div></div>;
    })()}
  </div>

  {/* ARRAYS TABLE */}

  <div
    className="epvs-arrays-table-wrap"
    style={{
      width: "100%",
      overflowX: "auto",
      border: "1px solid #dbe3ec",
      borderRadius: 10,
    }}
  >
    <table
      className="epvs-arrays-table"
      style={{
        width: "100%",
        minWidth: 1050,
        borderCollapse: "separate",
        borderSpacing: 0,
        fontSize: 12,
      }}
    >
      <thead>
        <tr
          style={{
            background: "#f8fafc",
          }}
        >
          <th
            style={{
              padding: "12px 10px",
              textAlign: "left",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            Array
          </th>

          <th
            style={{
              padding: "12px 10px",
              textAlign: "left",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            Panels
          </th>

          <th
            style={{
              padding: "12px 10px",
              textAlign: "left",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            Panel Wp
          </th>

          <th
            style={{
              padding: "12px 10px",
              textAlign: "left",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            Orientation °
          </th>

          <th
            style={{
              padding: "12px 10px",
              textAlign: "left",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            Pitch °
          </th>

          <th
            style={{
              padding: "12px 10px",
              textAlign: "left",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            Irradiance / Kk
          </th>

          <th
            style={{
              padding: "12px 10px",
              textAlign: "left",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            Shade SF
          </th>

          <th
            style={{
              padding: "12px 10px",
              textAlign: "right",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            System size
          </th>

          <th
            style={{
              padding: "12px 10px",
              textAlign: "right",
              color: "#172554",
              fontWeight: 700,
              borderBottom: "1px solid #dbe3ec",
              whiteSpace: "nowrap",
            }}
          >
            Generation
          </th>
        </tr>
      </thead>

      <tbody>
        {data.arrays
          .slice(0, 6)
          .map((array, index) => ({ array, index }))
          .filter(({ array }) => Number(array.panelCount || 0) > 0)
          .map(({ array, index }) => {
            const calculated = results.arrays[index];

            const inputStyle = {
              width: "100%",
              boxSizing: "border-box",
              padding: "9px 8px",
              border: "1px solid #cbd5e1",
              borderRadius: 7,
              background: "#f1f5f9",
              color: "#475569",
              fontSize: 12,
              outline: "none",
              cursor: "not-allowed",
            };

            const calculatedStyle = {
              padding: "9px 8px",
              background: "#f0fdf4",
              border: "1px solid #bbf7d0",
              borderRadius: 7,
              color: "#26783a",
              fontWeight: 700,
              textAlign: "right",
              whiteSpace: "nowrap",
            };

            return (
              <tr key={index}>
                {/* ARRAY */}

                <td
                  style={{
                    padding: "10px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                    fontWeight: 700,
                    color: "#172554",
                    whiteSpace: "nowrap",
                  }}
                >
                  Array {index + 1}
                </td>

                {/* PANELS */}

                <td
                  style={{
                    padding: "8px 6px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                  }}
                >
                  <input
                    type="text"
                    value={array.panelCount}
                    min={1}
                    style={inputStyle}
                    readOnly
                    aria-label="Panels"
                  />
                </td>

                {/* PANEL WATTAGE */}

                <td
                  style={{
                    padding: "8px 6px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                  }}
                >
                  <input
                    type="text"
                    value={array.panelWattage || 0}
                    readOnly
                    aria-label="Panel wattage (Wp)"
                    style={{
                      ...inputStyle,
                      background: "#f1f5f9",
                      cursor: "not-allowed",
                    }}
                  />
                </td>

                {/* ORIENTATION */}

                <td
                  style={{
                    padding: "8px 6px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                  }}
                >
                  <input
                    type="text"
                    value={array.orientation}
                    min={-180}
                    max={180}
                    style={inputStyle}
                    readOnly
                    aria-label="Orientation"
                  />
                </td>

                {/* PITCH */}

                <td
                  style={{
                    padding: "8px 6px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                  }}
                >
                  <input
                    type="text"
                    value={array.pitch}
                    min={0}
                    max={90}
                    style={inputStyle}
                    readOnly
                    aria-label="Pitch"
                  />
                </td>

                {/* IRRADIANCE */}

                <td
                  style={{
                    padding: "8px 6px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                  }}
                >
                  <input
          type="text"
          value={array.irradiance}
          readOnly
          aria-label="Irradiance / Kk"
          style={{
            ...inputStyle,
            background: "#f1f5f9",
            cursor: "not-allowed",
          }}
        />
                </td>

                {/* SHADE FACTOR */}

                <td
                  style={{
                    padding: "8px 6px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                  }}
                >
                  <input
                    type="text"
                    value={array.shading}
                    min={0}
                    max={1}
                    step={0.01}
                    style={inputStyle}
                    readOnly
                    aria-label="Shade factor"
                  />
                </td>

                {/* SYSTEM SIZE */}

                <td
                  style={{
                    padding: "8px 10px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                  }}
                >
                  <div style={calculatedStyle}>
                    {calculated
                      ? `${Number(
                          calculated.systemSize || 0
                        ).toFixed(2)} kWp`
                      : "0.00 kWp"}
                  </div>
                </td>

                {/* GENERATION */}

                <td
                  style={{
                    padding: "8px 10px",
                    borderBottom:
                      index === 2
                        ? "none"
                        : "1px solid #e2e8f0",
                  }}
                >
                  <div style={calculatedStyle}>
                    {calculated
                      ? `${Math.round(
                          calculated.generation || 0
                        ).toLocaleString("en-GB")} kWh`
                      : "0 kWh"}
                  </div>
                </td>
              </tr>
            );
          })}
      </tbody>
  <tfoot>
    {(() => {
      const populatedArrays = results.arrays.filter(
        (array) => Number(array.panelCount || 0) > 0
      )

      const average = (key) =>
        populatedArrays.length
          ? populatedArrays.reduce(
              (total, array) => total + Number(array[key] || 0),
              0
            ) / populatedArrays.length
          : 0

      const totalPanels = populatedArrays.reduce(
        (total, array) => total + Number(array.panelCount || 0),
        0
      )

      const totalSystemSize = populatedArrays.reduce(
        (total, array) => total + Number(array.systemSize || 0),
        0
      )

      const totalGeneration = populatedArrays.reduce(
        (total, array) => total + Number(array.generation || 0),
        0
      )

      const totalCellStyle = {
        padding: "8px 10px",
        borderTop: "1px solid #bbdfc1",
        background: "#f0fdf4",
        color: "#26783a",
        fontWeight: 700,
        textAlign: "right",
        whiteSpace: "nowrap",
      }

      const totalLabelStyle = {
        ...totalCellStyle,
        textAlign: "left",
      }

      return (
        <tr style={{ background: "#e8f5eb" }}>
          <td style={totalLabelStyle}>
            <div>Total</div>
            <div
              style={{
                marginTop: 3,
                fontSize: 10,
                fontWeight: 500,
                color: "#4d7047",
              }}
            >
              {results.numberOfArrays} array
              {results.numberOfArrays !== 1 ? "s" : ""}
            </div>
          </td>

          <td style={totalCellStyle}>
            {totalPanels.toLocaleString("en-GB")}
          </td>

          <td style={totalCellStyle}>
            {average("panelWattage").toFixed(0)}
            <div style={{ fontSize: 10, fontWeight: 500, color: "#4d7047" }}>
              avg Wp
            </div>
          </td>

          <td style={totalCellStyle}>
            {average("orientation").toFixed(1)}°
            <div style={{ fontSize: 10, fontWeight: 500, color: "#4d7047" }}>
              avg
            </div>
          </td>

          <td style={totalCellStyle}>
            {average("pitch").toFixed(1)}°
            <div style={{ fontSize: 10, fontWeight: 500, color: "#4d7047" }}>
              avg
            </div>
          </td>

          <td style={totalCellStyle}>
            {average("irradiance").toFixed(0)}
            <div style={{ fontSize: 10, fontWeight: 500, color: "#4d7047" }}>
              avg
            </div>
          </td>

          <td style={totalCellStyle}>
            {average("shading").toFixed(3)}
            <div style={{ fontSize: 10, fontWeight: 500, color: "#4d7047" }}>
              avg
            </div>
          </td>

          <td style={totalCellStyle}>
            {totalSystemSize.toFixed(2)} kWp
          </td>

          <td style={totalCellStyle}>
            {totalGeneration.toFixed(2)} kWh
          </td>
        </tr>
      )
    })()}
  </tfoot>
    </table>
  </div>


</Card>

        {/* =================================================
    BATTERY & INVERTER
    ================================================= */}

<Card
  title="System Equipment"
  subtitle="Equipment imported directly from the OpenSolar system design."
>
  <style>{`
    .epvs-system-equipment-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
      align-items: stretch;
    }
    @media (max-width: 640px) {
      .epvs-system-equipment-grid {
        grid-template-columns: minmax(0, 1fr);
        gap: 10px;
      }
      .epvs-system-equipment-grid > div {
        padding: 12px !important;
      }
      .epvs-system-equipment-grid > div > div:first-child {
        margin-bottom: 8px !important;
      }
    }
  `}</style>
  <div className="epvs-system-equipment-grid">
    {[
      ["Battery configuration", data?.openSolar?.hardware?.batteries || [], "kWh"],
      ["Inverter capacity (kW)", data?.openSolar?.hardware?.inverters || [], "kW"],
      ["EV Charger", data?.openSolar?.hardware?.evChargers || [], "kW"],
    ].map(([label, items, unit]) => {
      const hasMultipleInverters =
        label === "Inverter capacity (kW)" &&
        items.some((item) => Number(item.quantity || 1) > 1)

      return (
      <div
        key={label}
        style={{
          minWidth: 0,
          padding: 18,
          border: hasMultipleInverters
            ? "2px solid #dc2626"
            : "1px solid #dbe3ec",
          borderRadius: 10,
          background: hasMultipleInverters ? "#fef2f2" : "#f8fafc",
          boxSizing: "border-box",
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 700, color: "#172554", marginBottom: 14, overflowWrap: "anywhere" }}>
          {label}
        </div>
        {items.length ? (
          items.map((item, index) => (
            <div key={index} style={{ minWidth: 0, color: "#334155" }}>
              <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.45, overflowWrap: "anywhere" }}>
                {item.manufacturer || "Manufacturer not provided"}
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.45, marginBottom: 14, overflowWrap: "anywhere" }}>
                {item.model || "Model not provided"}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 14, lineHeight: 1.45 }}>
                <span>Capacity / power</span>
                <strong>{Number(item.capacity) > 0 ? item.capacity + " " + unit : "—"}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 14, lineHeight: 1.45 }}>
                <span>Quantity</span>
                <strong>{Number(item.quantity || 1)}</strong>
              </div>
            </div>
          ))
        ) : (
          <div style={{ fontSize: 14, color: "#64748b", lineHeight: 1.5 }}>
            No information returned by OpenSolar.
          </div>
        )}
      </div>
      )
    })}
  </div>
</Card>

        {/* =================================================
            TARIFF
            ================================================= */}

                  <Card
            title={
              <span className="octopus-flux-heading"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 16,
                  width: "100%",
                }}
              >
                <span>Get current Octopus Flux rates</span>
                <button
                  type="button"
                  onClick={getCurrentFluxRates}
                  disabled={loadingFluxRates}
                  style={{
                    ...styles.primary,
                    opacity: loadingFluxRates ? 0.65 : 1,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <OctopusLogo />
                  {loadingFluxRates ? "Getting rates…" : "Get current rates"}
                </button>
              </span>
            }
            subtitle="Uses the customer postcode to identify the electricity region and retrieves the current Flux import and export rates from Octopus."
          >
            <div className="octopus-flux-card">
              <style>{`
                .octopus-flux-card input {
                  width: 100%;
                  box-sizing: border-box;
                  border: 1px solid #cbd5e1;
                  border-radius: 8px;
                  padding: 7px 10px;
                  font-family: inherit;
                  font-size: 12px;
                  background: #fff;
                  color: #172554;
                }

                .octopus-flux-card input[readonly] {
                  background: #f1f5f9;
                  color: #334155;
                }
                .octopus-flux-card, .octopus-flux-card * { min-width: 0; }
                @media (max-width: 640px) {
                  .octopus-flux-heading { flex-direction: column; align-items: stretch !important; gap: 12px !important; }
                  .octopus-flux-heading > button { width: 100%; justify-content: center; white-space: normal !important; }
                  .octopus-flux-rates-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important; }
                  .octopus-flux-rates-grid > div:first-child { grid-column: 1 / -1; }
                  .octopus-flux-rates-grid .octopus-flux-rate-label { grid-column: 1 / -1; padding: 10px 12px !important; background: #f8fafc; }
                  .octopus-flux-rates-grid > div { overflow-wrap: anywhere; }
                  .octopus-flux-rates-grid > div:nth-child(3n + 2), .octopus-flux-rates-grid > div:nth-child(3n + 3) { text-align: center; padding: 8px !important; }
                  .octopus-flux-rates-grid input { font-size: 14px; padding: 8px 6px; text-align: center; }
                  .octopus-flux-rates-grid > div:first-child > div { flex-direction: column; align-items: flex-start !important; gap: 4px !important; }
                  .octopus-flux-rates-grid > div:first-child span:last-child { white-space: normal !important; overflow-wrap: anywhere; }
                }
              `}</style>

            {fluxRateError && (
              <div
                style={{
                  marginBottom: 12,
                  padding: "10px 12px",
                  borderRadius: 8,
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#b91c1c",
                  fontSize: 12,
                }}
              >
                {fluxRateError}
              </div>
            )}

            <div className="octopus-flux-rates-grid"
              style={{
                display: "grid",
                gridTemplateColumns: "1.2fr 1fr 1fr",
                border: "1px solid #dbe3ec",
                borderRadius: 10,
                overflow: "hidden",
                minWidth: 0,
              }}
            >
              <div
                style={{
                  background: "#f8fafc",
                  padding: "13px 16px",
                  fontWeight: 700,
                  fontSize: 12,
                  borderBottom: "1px solid #dbe3ec",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%" }}>
                  <span>Rate</span>
                  {data.fluxRatesRetrievedAt && (
                    <span style={{ fontSize: 10, fontWeight: 500, color: "#64748b", whiteSpace: "nowrap" }}>
                      Retrieved {new Date(data.fluxRatesRetrievedAt).toLocaleString("en-GB")}
                    </span>
                  )}
                </div>
              </div>

              <div
                style={{
                  background: "#e2e2e2",
                  padding: "13px 16px",
                  fontWeight: 700,
                  fontSize: 12,
                  textAlign: "center",
                  borderBottom: "1px solid #dbe3ec",
                  borderLeft: "1px solid #dbe3ec",
                }}
              >
                Import
              </div>

              <div
                style={{
                  background: "#e2e2e2",
                  padding: "13px 16px",
                  fontWeight: 700,
                  fontSize: 12,
                  textAlign: "center",
                  borderBottom: "1px solid #dbe3ec",
                  borderLeft: "1px solid #dbe3ec",
                }}
              >
                Export
              </div>

              <div
                style={{
                  padding: 12,
                  fontSize: 13,
                  fontWeight: 600,
                  borderBottom: "1px solid #dbe3ec",
                }}
                className="octopus-flux-rate-label"
              >
                Day Rate (p/kWh)
              </div>

              <div style={{ padding: 8, borderBottom: "1px solid #dbe3ec", borderLeft: "1px solid #dbe3ec" }}>
                <Input
                  label=""
                  type="text"
                  value={data.fluxDayImport}
                  readOnly
                  onChange={(value) => update("fluxDayImport", value)}
                  min={0}
                  step={0.01}
                />
              </div>

              <div style={{ padding: 8, borderBottom: "1px solid #dbe3ec", borderLeft: "1px solid #dbe3ec" }}>
                <Input
                  label=""
                  type="text"
                  value={data.fluxDayExport}
                  readOnly
                  onChange={(value) => update("fluxDayExport", value)}
                  min={0}
                  step={0.01}
                />
              </div>

              <div
                style={{
                  padding: 12,
                  fontSize: 13,
                  fontWeight: 600,
                  borderBottom: "1px solid #dbe3ec",
                }}
                className="octopus-flux-rate-label"
              >
                Flux Rate (p/kWh)
              </div>

              <div style={{ padding: 8, borderBottom: "1px solid #dbe3ec", borderLeft: "1px solid #dbe3ec" }}>
                <Input
                  label=""
                  type="text"
                  value={data.fluxImport}
                  readOnly
                  onChange={(value) => update("fluxImport", value)}
                  min={0}
                  step={0.01}
                />
              </div>

              <div style={{ padding: 8, borderBottom: "1px solid #dbe3ec", borderLeft: "1px solid #dbe3ec" }}>
                <Input
                  label=""
                  type="text"
                  value={data.fluxExport}
                  readOnly
                  onChange={(value) => update("fluxExport", value)}
                  min={0}
                  step={0.01}
                />
              </div>

              <div
                style={{
                  padding: 12,
                  fontSize: 13,
                  fontWeight: 600,
                  borderBottom: "1px solid #dbe3ec",
                }}
                className="octopus-flux-rate-label"
              >
                Peak Rate (p/kWh)
              </div>

              <div style={{ padding: 8, borderBottom: "1px solid #dbe3ec", borderLeft: "1px solid #dbe3ec" }}>
                <Input
                  label=""
                  type="text"
                  value={data.fluxPeakImport}
                  readOnly
                  onChange={(value) => update("fluxPeakImport", value)}
                  min={0}
                  step={0.01}
                />
              </div>

              <div style={{ padding: 8, borderBottom: "1px solid #dbe3ec", borderLeft: "1px solid #dbe3ec" }}>
                <Input
                  label=""
                  type="text"
                  value={data.fluxPeakExport}
                  readOnly
                  onChange={(value) => update("fluxPeakExport", value)}
                  min={0}
                  step={0.01}
                />
              </div>

              <div
                style={{
                  padding: 12,
                  fontSize: 13,
                  fontWeight: 600,
                }}
                className="octopus-flux-rate-label"
              >
                Standing Charge (p/day)
              </div>

              <div
                style={{
                  padding: 8,
                  gridColumn: "span 2",
                  borderLeft: "1px solid #dbe3ec",
                }}
              >
                <Input
                  label=""
                  type="text"
                  value={data.fluxStandingCharge}
                  readOnly
                  onChange={(value) =>
                    update("fluxStandingCharge", value)
                  }
                  min={0}
                  step={0.01}
                />
              </div>
            </div>
            </div>
          </Card>

        {/* =================================================
    FINANCE
    ================================================= */}

<Card
  title="Payment"
  subtitle="Choose how the customer is paying for the system."
  action={
    <button
      type="button"
      onClick={saveCalculation}
      disabled={savingCalculation || !hasRequiredEnergyInputs}
      style={{
        ...styles.primary,
        opacity:
          savingCalculation || !hasRequiredEnergyInputs ? 0.65 : 1,
        cursor:
          savingCalculation || !hasRequiredEnergyInputs
            ? "default"
            : "pointer",
      }}
    >
      {savingCalculation
        ? "Saving..."
        : "Save payment & calculation"}
    </button>
  }
>
  {!savingCalculation && missingRequiredEnergyInputs.length > 0 && (
    <p
      style={{
        margin: "0 0 12px",
        color: "#dc2626",
        fontSize: 12,
        lineHeight: 1.5,
        fontWeight: 500,
      }}
      role="status"
    >
      To enable saving, please enter: {missingRequiredEnergyInputs.join(", ")}.
    </p>
  )}
  <div style={{ ...styles.grid, gridTemplateColumns: "repeat(4, minmax(0, 1fr))", alignItems: "end" }}>

    <Input
      label="System cost (£)"
      inputStyle={styles.paymentInput}
      type="number"
      value={data.systemCost}
      onChange={(value) =>
        update(
          "systemCost",
          value
        )
      }
      min={0}
    />

    <Input
      label="Deposit (£)"
      inputStyle={styles.paymentInput}
      type="number"
      value={data.deposit}
      onChange={(value) =>
        update(
          "deposit",
          value
        )
      }
      min={0}
    />

    <Input
      label="Admin fee (£)"
      inputStyle={styles.paymentInput}
      type="number"
      value={data.adminFee}
      readOnly
      onChange={() => {}}
      min={0}
    />

    <label style={styles.field}>
      <span>Payment method</span>
      <select
        value={data.paymentMethod === "Cash" ? "Cash" : (data.financeProductId || "")}
        onChange={(event) => {
          const selectedValue = event.target.value
          if (selectedValue === "Cash") {
            update("paymentMethod", "Cash")
            return
          }
          const productId = selectedValue
          const product = financeProducts.find(
            (item) => String(item.id) === String(productId)
          )
          update("paymentMethod", "Finance")
          update("financeProductId", productId)
          if (product) {
            update("financeTerm", Number(product.term || 0) / 12)
            update("financeRate", Number(product.apr || 0))
            update("financeFactor", Number(product.factor || 0))
          } else {
            update("financeTerm", "")
            update("financeRate", "")
            update("financeFactor", "")
          }
        }}
        style={styles.paymentInput}
      >
        <option value="">Select payment method</option>
        <option value="Cash">Cash</option>
        {eligibleFinanceProducts.map((product) => (
          <option key={product.id} value={product.id}>
            {product.lender || "Finance"}
            {product.term ? ` · ${product.term} months` : ""}
            {product.apr != null ? ` · ${product.apr}% APR` : ""}
            {Number(product.deferral_period) > 0
              ? ` · ${product.deferral_period} month${Number(product.deferral_period) === 1 ? "" : "s"} deferral`
              : ""}
          </option>
        ))}
      </select>
    </label>

    {(saveError || saveMessage) && (
      <div style={{
        marginTop: 12,
        fontSize: 11,
        color: saveError ? "#b42318" : "#299d48",
        fontWeight: 600,
        textAlign: "right",
        gridColumn: "1 / -1",
      }}>
        {saveError || saveMessage}
      </div>
    )}

  </div>
</Card>
        {/* =================================================
            RESULTS
            ================================================= */}

                  <>
            <Results
              results={results}
              data={data}
            />

            <ThirtyYearBreakdown
              thirtyYearProjection={thirtyYearProjection}
              data={data}
            />
          </>

        {/* =================================================
            FOOTER
            ================================================= */}

        <div
          style={{
            ...styles.footer,
            flexWrap: "wrap",
          }}
        >

          <button
            type="button"
            onClick={reset}
            style={
              styles.secondary
            }
          >
            <RotateCcw
              size={16}
            />
            Reset
          </button>

        </div>
      </div>
    </section>
  )
}

/*
 * =========================================================
 * CARD
 * =========================================================
 */

function Card({
  title,
  subtitle,
  className,
  action,
  children,
}) {
  return (
    <div
      className="card"
      style={{
        marginBottom: 20,
      }}
    >
      <div
        className="card-head"
      >
        <div>
          <h2>{title}</h2>

          <p>
            {subtitle}
          </p>
        </div>

        {action && <div style={{ marginLeft: "auto", flexShrink: 0 }}>{action}</div>}
      </div>

      {children}
    </div>
  )
}

/*
 * =========================================================
 * RESULTS
 * =========================================================
 */

function Results({
  results,
  data,
}) {
  // The result cards show how the proposed system's generation is allocated.
  // Keep this display breakdown tied to new-system generation only, so
  // self-consumption + battery contribution + export always equals generation.
  const generationKwh = Math.max(0, Number(results.generation || 0));
  const solarSelfConsumptionKwh = Math.min(
    generationKwh,
    Math.max(0, Number(results.solarSelfConsumption || 0))
  );
  const batterySelfConsumptionKwh = Math.min(
    Math.max(0, generationKwh - solarSelfConsumptionKwh),
    Math.max(0, Number(results.batteryContribution || 0))
  );
  // Show only battery self-consumption from the solar-generation allocation.
  // Grid force-charge energy is excluded from this headline card.
  const batteryContributionKwh = batterySelfConsumptionKwh;
  const exportKwh = Math.max(
    0,
    generationKwh - solarSelfConsumptionKwh - batterySelfConsumptionKwh
  );
  const generationPercentage = (kwh) =>
    generationKwh > 0 ? (kwh / generationKwh) * 100 : 0;
  const formatEnergy = (kwh) =>
    `${Math.round(kwh).toLocaleString("en-GB")} kWh`;
  const percentageFooter = (percentageKwh = generationKwh) => (
    <div
      style={{
        marginTop: "auto",
        paddingTop: 8,
        borderTop: "1px solid #e5e7eb",
        color: "#64748b",
        fontSize: 11,
        lineHeight: 1.3,
        fontWeight: 500,
      }}
    >
      {generationPercentage(percentageKwh).toFixed(2)}% of generation
    </div>
  );

  const cards = [
    [
      "System size",
      `${Number(results.systemSize || 0).toFixed(
        2
      )} kWp`,
    ],

    [
      "Estimated generation",
      formatEnergy(generationKwh),
      percentageFooter(),
    ],

    [
      "Solar self-consumption",
      formatEnergy(solarSelfConsumptionKwh),
      percentageFooter(solarSelfConsumptionKwh),
    ],

    [
      "Battery contribution",
      formatEnergy(batteryContributionKwh),
      percentageFooter(batterySelfConsumptionKwh),
    ],

    [
      "Estimated export",
      formatEnergy(exportKwh),
      percentageFooter(exportKwh),
    ],

    [
      "Monthly finance",
      data.paymentMethod ===
      "Finance"
        ? `£${Number(results.monthlyPayment || 0).toFixed(2)}`
        : "Cash",
    ],

  ]

  return (
    <div
      className="card"
      style={{
        marginBottom: 20,
      }}
    >
      <div
        className="card-head"
      >
        <div>
          <h2>
            EPVS calculation
            results
          </h2>

          <p>
            {data.customerName ||
              "New calculation"}{" "}
            ·{" "}
            {data.postcode ||
              "No postcode entered"}
          </p>
        </div>

        <div
          style={
            styles.badge
          }
        >
          EPVS methodology model
        </div>
      </div>

      <style>{`
        @media (max-width: 640px) {
          .epvs-results-grid {
            grid-template-columns: minmax(0, 1fr) !important;
            gap: 10px !important;
          }
          .epvs-results-grid .epvs-result-card {
            padding: 12px !important;
            gap: 5px !important;
          }
          .epvs-results-grid .epvs-result-card span {
            font-size: 13px;
            line-height: 1.35;
          }
          .epvs-results-grid .epvs-result-card strong {
            font-size: 18px;
            line-height: 1.25;
            overflow-wrap: anywhere;
          }
        }
      `}</style>
      <div
        className="epvs-results-grid"
        style={styles.resultGrid}
      >
        {cards.map(
          ([label, value, footer]) => (
            <div
              key={label}
              className="epvs-result-card"
              style={{ ...styles.resultCard, display: "flex", flexDirection: "column" }}
            >
              <span>
                {label}
              </span>

              <strong>
                {value}
              </strong>

              {footer && footer}
            </div>
          )
        )}
      </div>
    </div>
  )
}

/*
 * =========================================================
 * STYLES
 * =========================================================
 */

const styles = {
  wrapper: {
    width: "100%",
    maxWidth: "none",
    margin: 0,
    boxSizing: "border-box",
  },

  stepper: {
    display: "grid",
    gridTemplateColumns:
      "repeat(6, minmax(70px, 1fr))",
    gap: 8,
    marginBottom: 20,
    overflowX: "auto",
    paddingBottom: 5,
  },

  step: {
    border: 0,
    background:
      "transparent",
    cursor: "pointer",
    display: "flex",
    flexDirection:
      "column",
    alignItems:
      "center",
    gap: 7,
    color:
      "#334155",
    fontSize: 12,
    whiteSpace:
      "nowrap",
  },

  stepCircle: {
    width: 34,
    height: 34,
    borderRadius:
      "50%",
    display: "flex",
    alignItems:
      "center",
    justifyContent:
      "center",
  },

  grid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(2, minmax(0, 1fr))",
    gap: 18,
  },

  field: {
    display: "flex",
    flexDirection:
      "column",
    gap: 7,
  },

  paymentInput: {
    width: "100%",
    boxSizing: "border-box",
    minHeight: 42,
    padding: "10px 12px",
    border: "1px solid #d9dadd",
    borderRadius: 7,
    background: "#fff",
    fontSize: 13,
    color: "#172554",
    fontFamily: "inherit",
    outlineOffset: 1,
  },

  toggleRow: {
    display: "flex",
    alignItems:
      "center",
    justifyContent:
      "space-between",
    minHeight: 42,
  },

  toggle: {
    border: 0,
    width: 44,
    height: 24,
    borderRadius:
      20,
    padding: 2,
    cursor:
      "pointer",
  },

  toggleKnob: {
    display:
      "block",
    width: 20,
    height: 20,
    background:
      "white",
    borderRadius:
      "50%",
    transition:
      "transform .15s",
  },

  footer: {
    display: "flex",
    justifyContent:
      "space-between",
    alignItems:
      "center",
    marginTop: 10,
  },

  primary: {
    border: 0,
    background:
      "#172554",
    color: "white",
    borderRadius: 8,
    padding:
      "11px 16px",
    display:
      "inline-flex",
    alignItems:
      "center",
    gap: 8,
    cursor:
      "pointer",
    fontWeight: 600,
  },

  secondary: {
    border:
      "1px solid #d7dee8",
    background:
      "white",
    color:
      "#334155",
    borderRadius: 8,
    padding:
      "10px 14px",
    display:
      "inline-flex",
    alignItems:
      "center",
    gap: 8,
    cursor:
      "pointer",
  },

  badge: {
    background:
      "#fff7ed",
    color:
      "#9a3412",
    borderRadius:
      999,
    padding:
      "6px 10px",
    fontSize: 12,
    fontWeight: 600,
  },

  resultGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(6, minmax(0, 1fr))",
    gap: 12,
  },

  resultCard: {
    border:
      "1px solid #e5e7eb",
    borderRadius: 10,
    padding: 16,
    display: "flex",
    flexDirection:
      "column",
    gap: 7,
  },
}
