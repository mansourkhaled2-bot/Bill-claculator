


window.ptLoadPdfLibs = function () {
  if (window.__ptPdfLibs) return window.__ptPdfLibs;
  const load = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('PDF library not loaded (internet needed the first time).')); document.head.appendChild(s); });
  window.__ptPdfLibs = Promise.all([
    window.html2canvas ? 0 : load('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'),
    (window.jspdf && window.jspdf.jsPDF) ? 0 : load('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')
  ]).catch(e => { window.__ptPdfLibs = null; throw e; });
  return window.__ptPdfLibs;
};

window.lucide = window.lucide || { createIcons: function () {} };

(function(){
  function hide(){var l=document.getElementById('pt-loader');if(!l)return;l.style.opacity='0';l.style.pointerEvents='none';setTimeout(function(){l.remove();},350);}
  window.addEventListener('load',function(){requestAnimationFrame(function(){setTimeout(hide,300);});});
  setTimeout(hide,10000); // never leave the app stuck behind the loader
})();


    let currencySymbol = 'LE';
    let taxRate = 0.20;

    const getTodayDateStr = () => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const getCurrentMonthStr = () => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };

    let activeAttendanceDate = getTodayDateStr();
    let selectedPayrollMonth = getCurrentMonthStr();

    // Attendance automatically starts a fresh active month. Previous months are
    // archived locally so payroll history is preserved instead of being deleted.
    const ATTENDANCE_ARCHIVE_KEY = 'paytrack_attendance_archive_v1';
    const ATTENDANCE_ACTIVE_MONTH_KEY = 'paytrack_attendance_active_month_v1';
    // The archive can be read hundreds of times while payroll formulas are evaluated.
    // Keep one in-memory copy instead of parsing the full JSON blob on every read.
    let attendanceArchiveCache = null;

    function getAttendanceArchive() {
      if (attendanceArchiveCache) return attendanceArchiveCache;
      try {
        const value = JSON.parse(localStorage.getItem(ATTENDANCE_ARCHIVE_KEY) || '{}');
        attendanceArchiveCache = value && typeof value === 'object' ? value : {};
      } catch (_) { attendanceArchiveCache = {}; }
      return attendanceArchiveCache;
    }

    function saveAttendanceArchive(value) {
      attendanceArchiveCache = value && typeof value === 'object' ? value : {};
      try { localStorage.setItem(ATTENDANCE_ARCHIVE_KEY, JSON.stringify(attendanceArchiveCache)); } catch (_) {}
    }

    window.addEventListener('storage', event => {
      if (event.key === ATTENDANCE_ARCHIVE_KEY) attendanceArchiveCache = null;
    });

    function attendanceMonthFromDate(dateStr) {
      return String(dateStr || '').slice(0, 7);
    }

    function isFridayDate(dateStr) {
      if (!dateStr) return false;
      const parts = String(dateStr).split('-').map(Number);
      if (parts.length !== 3 || parts.some(Number.isNaN)) return false;
      return new Date(parts[0], parts[1] - 1, parts[2]).getDay() === 5;
    }

    function isFridayOffLog(log) {
      return log && log.status === 'Friday Off';
    }

    function resetAttendanceForNewMonth(force = false) {
      const now = new Date();
      const currentMonth = getCurrentMonthStr();
      const isFirstDay = now.getDate() === 1;
      let lastMonth = '';
      try { lastMonth = localStorage.getItem(ATTENDANCE_ACTIVE_MONTH_KEY) || ''; } catch (_) {}

      // First run: establish the current month without deleting existing data.
      if (!lastMonth) {
        try { localStorage.setItem(ATTENDANCE_ACTIVE_MONTH_KEY, currentMonth); } catch (_) {}
        activeAttendanceDate = getTodayDateStr();
        return false;
      }

      // Normally switch automatically whenever the calendar month changes. On the
      // first day this guarantees the new monthly attendance cycle is immediately clean.
      if (!force && lastMonth === currentMonth) return false;
      if (!force && !isFirstDay && lastMonth !== currentMonth) {
        // A missed first-day visit is still handled safely on the next visit.
      }

      const archive = getAttendanceArchive();
      const previousMonth = lastMonth;

      employees.forEach(emp => {
        if (!emp) return;
        const logs = emp.dailyLogs || {};
        const empArchive = archive[String(emp.id)] && typeof archive[String(emp.id)] === 'object'
          ? archive[String(emp.id)] : {};

        Object.entries(logs).forEach(([dateStr, log]) => {
          const month = attendanceMonthFromDate(dateStr);
          if (month && month !== currentMonth) {
            empArchive[dateStr] = log;
            delete logs[dateStr];
          }
        });

        archive[String(emp.id)] = empArchive;
        if (!emp.dailyLogs) emp.dailyLogs = {};
      });

      saveAttendanceArchive(archive);
      try { localStorage.setItem(ATTENDANCE_ACTIVE_MONTH_KEY, currentMonth); } catch (_) {}
      activeAttendanceDate = getTodayDateStr();
      try { saveAllData({silent:true}); } catch (_) {}
      return previousMonth !== currentMonth;
    }

    function getAttendanceLogForDate(emp, dateStr, create = true) {
      if (!emp) return {status:'Not Recorded', overtime:0, regularHours:0};
      if (!emp.dailyLogs) emp.dailyLogs = {};
      if (emp.dailyLogs[dateStr]) return emp.dailyLogs[dateStr];

      // Newly added employees start with zero recorded attendance and zero overtime.
      // Keep unrecorded dates neutral so they do not count as Present or Absent until
      // the user explicitly records a status.
      if (emp.attendanceStartsBlank) {
        const blank = {status:'Not Recorded', overtime:0, regularHours:0, attendanceRecorded:false};
        if (create) emp.dailyLogs[dateStr] = blank;
        return blank;
      }

      const currentMonth = getCurrentMonthStr();
      if (attendanceMonthFromDate(dateStr) !== currentMonth) {
        const archived = getAttendanceArchive();
        const saved = archived[String(emp.id)]?.[dateStr];
        if (saved) return saved;
      }

      if (!create) return null;
      const friday = isFridayDate(dateStr);
      emp.dailyLogs[dateStr] = friday
        ? {status:'Friday Off', overtime:0, regularHours:0}
        : {status:'Present', overtime:0, regularHours:8};
      return emp.dailyLogs[dateStr];
    }

    function forEachAttendanceLogInMonth(emp, month, callback) {
      if (!emp || typeof callback !== 'function') return;
      const active = emp.dailyLogs || {};
      Object.entries(active).forEach(([dateStr, log]) => {
        if (String(dateStr).startsWith(String(month || ''))) callback(dateStr, log);
      });

      const archive = getAttendanceArchive();
      const historical = archive[String(emp.id)] || {};
      Object.entries(historical).forEach(([dateStr, log]) => {
        if (String(dateStr).startsWith(String(month || '')) && !active[dateStr]) callback(dateStr, log);
      });
    }

    function updateLiveClock() {
      const now = new Date();
      const locale = 'en-US';

      const dateOptions = { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' };
      const timeOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true };

      const dateStr = now.toLocaleDateString(locale, dateOptions);
      const timeStr = now.toLocaleTimeString(locale, timeOptions);

      const dateEl = document.getElementById('live-date');
      const timeEl = document.getElementById('live-time');

      if (dateEl) dateEl.textContent = dateStr;
      if (timeEl) timeEl.textContent = timeStr;
    }

    setInterval(updateLiveClock, 1000);
    // Check for a new calendar month once per minute. This is intentionally sparse
    // so it does not contribute noticeable UI lag.
    setInterval(() => {
      try {
        const before = (() => { try { return localStorage.getItem(ATTENDANCE_ACTIVE_MONTH_KEY) || ''; } catch (_) { return ''; } })();
        const changed = resetAttendanceForNewMonth();
        if (changed || before === '') render();
      } catch (_) {}
    }, 60000);

    function generateInitialDailyLogs() {
      const logs = {};
      const today = new Date();
      for (let i = 0; i < 30; i++) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        logs[dateStr] = { status: i === 5 ? 'Absent' : 'Present', overtime: i % 3 === 0 ? 2 : 0, regularHours: 8 };
      }
      return logs;
    }

    // New employees begin with no attendance recorded and zero overtime.
    // Attendance is only counted after a status is explicitly selected.
    function generateNewEmployeeDailyLogs() {
      return {};
    }

    const DEFAULT_COLUMNS = [
      { id: 'index', title: '#', visible: true, isBuiltIn: true, type: 'text', align: 'center' },
      { id: 'employee', title: 'اسم الموظف', visible: true, isBuiltIn: true, type: 'text', mode: 'manual' },
      { id: 'basicSalary', title: 'اساسي', visible: true, isBuiltIn: false, type: 'text', mode: 'manual', defaultValue: 0 },
      { id: 'incentives', title: 'حوافز', visible: true, isBuiltIn: false, type: 'text', mode: 'manual', defaultValue: 0 },
      { id: 'regularityBonus', title: 'انتظام', visible: true, isBuiltIn: false, type: 'formula', mode: 'formula', userDefinedFormula: true, formula: 'Math.max(0, 1000 - Math.min([absentDays], 2) * 500)' },
      { id: 'meals', title: 'وجبات', visible: true, isBuiltIn: false, type: 'formula', mode: 'formula', userDefinedFormula: true, formula: '[mealDays] * 20' },
      { id: 'overtimePay', title: 'اضافي', visible: true, isBuiltIn: false, type: 'formula', mode: 'formula', userDefinedFormula: true, formula: '([overtimeHours] - [fridayOvertimeHours]) * [overtimeRate] + [fridayOvertimeHours] * [rate] * 2' },
      { id: 'officialVacationPay', title: 'اجازات رسمية', visible: true, isBuiltIn: false, type: 'formula', mode: 'formula', userDefinedFormula: true, formula: '[officialVacationHours] * [rate] * 2' },
      { id: 'vacationBonus', title: 'مكافأة أجازات', visible: true, isBuiltIn: false, type: 'formula', mode: 'formula', userDefinedFormula: true, formula: 'Math.max(0, 600 - Math.min([vacationDays], 2) * 300)' },
      { id: 'advance', title: 'سلفة', visible: true, isBuiltIn: false, type: 'text', mode: 'manual', defaultValue: 0 },
      { id: 'insurance', title: 'تأمينات', visible: true, isBuiltIn: false, type: 'text', mode: 'manual', defaultValue: 0 },
      { id: 'absenceDeduction', title: 'غياب', visible: true, isBuiltIn: false, type: 'formula', mode: 'formula', userDefinedFormula: true, formula: '[absentDays] * [rate] * 8' },
      { id: 'deductions', title: 'المستقطع', visible: true, isBuiltIn: false, type: 'formula', mode: 'formula', userDefinedFormula: true, formula: '[غياب] + [سلفة] + [تأمينات]' },
      { id: 'total', title: 'المجموع', visible: true, isBuiltIn: false, type: 'formula', mode: 'formula', userDefinedFormula: true, formula: '[basicSalary] + [incentives] + [regularityBonus] + [meals] + [overtimePay] + [officialVacationPay] + [vacationBonus] - [deductions]' },
      { id: 'actions', title: 'Actions', visible: true, isBuiltIn: true, type: 'text', align: 'center' }
    ];

    let columns = JSON.parse(JSON.stringify(DEFAULT_COLUMNS));
    Object.defineProperty(window,'columns',{configurable:true,get:()=>columns,set:v=>{columns=Array.isArray(v)?v:[];}});

    // Start with an empty employee list. Existing saved browser data is loaded below.
    let employees = [];

    let globalSearchQuery = '';
    let attendanceSearchQuery = '';
    let attendanceSearchTimer = 0;
    let attendanceSearchFrame = 0;
    const PAYTRACK_TABLES_KEY = 'paytrack_tables_v1';
    let paytrackTables = [];
    let activePaytrackTableId = '';

    Object.defineProperty(window,'employees',{configurable:true,get:()=>employees,set:v=>{employees=Array.isArray(v)?v:[];}});

    // Public bridge for the secure online sync layer. These functions close over
    // PayTrack's real lexical state so cloud sync can update the actual app data.
    window.paytrackGetSharedState=function(){
      syncActivePaytrackTable();
      return {
        revision:Date.now(),
        updatedAt:new Date().toISOString(),
        employees:JSON.parse(JSON.stringify(employees)),
        tables:JSON.parse(JSON.stringify(paytrackTables)),
        activeTableId:activePaytrackTableId
      };
    };
    window.paytrackApplySharedState=function(st){
      if(!st) return;
      if(Array.isArray(st.tables) && st.tables.length){
        paytrackTables=JSON.parse(JSON.stringify(st.tables));
        activePaytrackTableId=st.activeTableId || paytrackTables[0].id;
        const active=paytrackTables.find(t=>t.id===activePaytrackTableId) || paytrackTables[0];
        employees=JSON.parse(JSON.stringify(active.employees||[]));
        columns=JSON.parse(JSON.stringify(active.columns||DEFAULT_COLUMNS));
      }else if(Array.isArray(st.employees)){
        employees=JSON.parse(JSON.stringify(st.employees));
      }
      try{localStorage.setItem('paytrack_employees',JSON.stringify(employees));}catch(e){}
      try{localStorage.setItem(PAYTRACK_TABLES_KEY,JSON.stringify(paytrackTables));}catch(e){}
    };

    function makePaytrackTable(name, seedEmployees, seedColumns) {
      return {
        id:'table_'+Math.random().toString(36).slice(2,10),
        name:name||'Payroll Table',
        employees:JSON.parse(JSON.stringify(seedEmployees||[])),
        columns:JSON.parse(JSON.stringify(seedColumns||DEFAULT_COLUMNS)),
        createdAt:Date.now()
      };
    }

    function syncActivePaytrackTable() {
      const t=paytrackTables.find(x=>x.id===activePaytrackTableId);
      if(!t) return;
      t.employees=JSON.parse(JSON.stringify(employees));
      t.columns=JSON.parse(JSON.stringify(columns));
    }

    function renderPaytrackTableSelector() {
      const sel=document.getElementById('paytrack-table-select');
      if(!sel) return;
      sel.innerHTML='';
      paytrackTables.forEach(t=>{
        const o=document.createElement('option');
        o.value=t.id;
        o.textContent=t.name;
        o.selected=t.id===activePaytrackTableId;
        sel.appendChild(o);
      });
    }

    window.paytrackAddTable=function(){
      const name=prompt('Enter a name for the new payroll table:','New Store');
      if(name===null) return;
      const clean=name.trim();
      if(!clean) return showToast('Please enter a table name.','error');

      syncActivePaytrackTable();
      const t=makePaytrackTable(clean,[],columns);
      paytrackTables.push(t);
      activePaytrackTableId=t.id;
      employees=t.employees;
      columns=t.columns;
      saveAllData();
      renderPaytrackTableSelector();
      render();
      showToast('Payroll table "'+clean+'" created.','success');
    };

    window.paytrackRenameTable=function(){
      const t=paytrackTables.find(x=>x.id===activePaytrackTableId);
      if(!t) return;
      const name=prompt('Enter the new payroll table name:',t.name);
      if(name===null) return;
      const clean=name.trim();
      if(!clean) return showToast('Please enter a table name.','error');
      t.name=clean;
      saveAllData();
      renderPaytrackTableSelector();
      showToast('Payroll table renamed to "'+clean+'".','success');
    };

    window.paytrackDeleteTable=function(){
      if(paytrackTables.length<=1) return showToast('You must keep at least one payroll table.','error');
      const t=paytrackTables.find(x=>x.id===activePaytrackTableId);
      if(!t) return;
      if(!confirm('Delete the payroll table "'+t.name+'" and all employees inside it?')) return;

      const idx=paytrackTables.findIndex(x=>x.id===t.id);
      paytrackTables.splice(idx,1);
      const next=paytrackTables[Math.max(0,idx-1)];
      activePaytrackTableId=next.id;
      employees=JSON.parse(JSON.stringify(next.employees||[]));
      columns=JSON.parse(JSON.stringify(next.columns||DEFAULT_COLUMNS));
      saveAllData();
      renderPaytrackTableSelector();
      render();
      showToast('Payroll table deleted.','success');
    };

    function ensureEmployeeCompensationSetup(){
      // Rates are configured in the separate Employee Rates panel, never as payroll columns.
      employees.forEach(e=>{
        if(!e.customData)e.customData={};
        e.rate=Number(e.rate)||0;
        e.overtimeRate=Number(e.overtimeRate)||0;
        e.regularHours=Number(e.regularHours)||8;
        if(!e.dailyLogs)e.dailyLogs={};
        Object.values(e.dailyLogs).forEach(log=>{ if(log&&log.regularHours==null) log.regularHours=8; });
      });
    }

    window.paytrackSwitchTable=function(id){
      if(!id || id===activePaytrackTableId) return;
      syncActivePaytrackTable();
      const t=paytrackTables.find(x=>x.id===id);
      if(!t) return;
      activePaytrackTableId=id;
      employees=JSON.parse(JSON.stringify(t.employees||[]));
      columns=JSON.parse(JSON.stringify(t.columns||DEFAULT_COLUMNS));
      ensureEmployeeCompensationSetup();
      saveAllData();
      renderPaytrackTableSelector();
      render();
      showToast('Switched to "'+t.name+'".','success');
    };

    function loadSavedData() {
      const savedEmps = localStorage.getItem('paytrack_employees');
      const savedCols = localStorage.getItem('paytrack_columns');
      const savedCurr = localStorage.getItem('paytrack_currency');
      const savedTax = localStorage.getItem('paytrack_tax');
      const savedMonth = localStorage.getItem('paytrack_selected_month');

      let loadedTables=null;
      try { loadedTables=JSON.parse(localStorage.getItem(PAYTRACK_TABLES_KEY)||'null'); } catch(_) {}

      if(Array.isArray(loadedTables) && loadedTables.length){
        paytrackTables=loadedTables;
        activePaytrackTableId=localStorage.getItem('paytrack_active_table_v1') || paytrackTables[0].id;
        if(!paytrackTables.some(t=>t.id===activePaytrackTableId)) activePaytrackTableId=paytrackTables[0].id;
        const t=paytrackTables.find(x=>x.id===activePaytrackTableId);
        employees=Array.isArray(t.employees)?t.employees:[];
        columns=Array.isArray(t.columns)?t.columns:JSON.parse(JSON.stringify(DEFAULT_COLUMNS));
      } else {
        if (savedEmps) employees = JSON.parse(savedEmps);
        if (savedCols) columns = JSON.parse(savedCols);
        paytrackTables=[makePaytrackTable('Main Payroll',employees,columns)];
        activePaytrackTableId=paytrackTables[0].id;
      }

      // Legacy employee fields become manual values. No automatic 1.5x overtime rate,
      // gross pay, tax, net pay, or official-vacation payroll is generated.
      employees.forEach(e=>{
        if(!e.customData)e.customData={};
        if(!Object.prototype.hasOwnProperty.call(e.customData,'hours') && e.hours != null)e.customData.hours=e.hours;
        if(!Object.prototype.hasOwnProperty.call(e.customData,'rate') && e.rate != null)e.customData.rate=e.rate;
        if(!Object.prototype.hasOwnProperty.call(e.customData,'overtimeRate') && e.overtimeRate != null)e.customData.overtimeRate=e.overtimeRate;
        if(!Object.prototype.hasOwnProperty.call(e.customData,'regularHours'))e.customData.regularHours=Number(e.regularHours)||8;
        e.rate = Number(e.customData.rate) || Number(e.rate) || 0;
        e.overtimeRate = Number(e.customData.overtimeRate) || Number(e.overtimeRate) || 0;
        e.regularHours = Number(e.customData.regularHours) || 8;
        if(!e.dailyLogs)e.dailyLogs={};
        Object.values(e.dailyLogs).forEach(log=>{ if(log && log.regularHours == null) log.regularHours=8; });
      });

      // Migrate older tables so every employee can have a regular hourly rate,
      // an overtime hourly rate, and an 8-hour regular workday without making
      // any of these columns structurally fixed.
      const ensureColumn = (id, title, indexAfterId) => {
        if(columns.some(c=>c && c.id===id)) return;
        const col = {id, title, visible:true, isBuiltIn:false, type:'text', mode:'manual'};
        let at = columns.findIndex(c=>c && c.id===indexAfterId);
        if(at < 0) at = Math.max(columns.length-1, 0);
        else at += 1;
        columns.splice(at, 0, col);
      };

      resetAttendanceForNewMonth();

      // Payroll columns are the primary data model. Only the row index and delete
      // action are structural UI helpers; every other column is editable/manual or
      // an explicit user-defined formula.
      columns.forEach(c=>{
        if(!c) return;
        if(c.id !== 'index' && c.id !== 'employee' && c.id !== 'actions') c.isBuiltIn = false;
        else if(c.id === 'employee') c.isBuiltIn = true;
      });

      // Migrate the previous mismatched default columns to the requested payroll model.
      // Values previously entered in the column labelled حوافز are preserved as incentives.
      let migratedLegacyIncentives = false;
      const legacyRateCol = columns.find(c => c && c.id === 'rate');
      if (legacyRateCol && String(legacyRateCol.title || '').trim() === 'حوافز') {
        migratedLegacyIncentives = true;
        employees.forEach(e => {
          if (!e.customData) e.customData = {};
          if (!Object.prototype.hasOwnProperty.call(e.customData, 'incentives') && Object.prototype.hasOwnProperty.call(e.customData, 'rate')) e.customData.incentives = e.customData.rate;
          // This old visible column was labelled as incentives, so don't silently use its value as hourly pay.
          if (e.rate != null && String(e.rate) === String(e.customData.rate ?? '')) e.rate = 0;
          delete e.customData.rate;
        });
        legacyRateCol.id = 'incentives';
        legacyRateCol.title = 'حوافز';
        legacyRateCol.type = 'text'; legacyRateCol.mode = 'manual'; delete legacyRateCol.formula;
      }
      const employeeNameCol = columns.find(c => c && c.id === 'employee');
      if (employeeNameCol && ['اساسي','الأساسي','Basic Salary'].includes(String(employeeNameCol.title || '').trim())) employeeNameCol.title = 'اسم الموظف';
      // Keep obsolete helper fields out of the payroll sheet; rates remain editable in the separate rates panel.
      columns.forEach(c => {
        if (!c) return;
        if (['hours','rate','overtimeRate','regularHours','attendance','department','maxAllowance','grossPay','tax','netPay'].includes(c.id)) c.visible = false;
      });
      const wantedColumns = DEFAULT_COLUMNS.filter(c => !['index','employee','actions'].includes(c.id));
      wantedColumns.forEach(def => {
        let col = columns.find(c => c && c.id === def.id);
        if (!col) { col = JSON.parse(JSON.stringify(def)); columns.splice(Math.max(columns.length-1,0), 0, col); }
        // Install these user-requested defaults once, while leaving later edits intact.
      });
      const PAYTRACK_FORMULA_RULES_APPLIED = 'paytrack_formula_rules_v5';
      let formulaRulesApplied = false;
      try { formulaRulesApplied = localStorage.getItem(PAYTRACK_FORMULA_RULES_APPLIED) === '1'; } catch(_) {}
      const wantedRules = {
        regularityBonus: {title:'انتظام', formula:'Math.max(0, 1000 - Math.min([absentDays], 2) * 500)'},
        meals: {title:'وجبات', formula:'[mealDays] * 20'},
        overtimePay: {title:'اضافي', formula:'([overtimeHours] - [fridayOvertimeHours]) * [overtimeRate] + [fridayOvertimeHours] * [rate] * 2'},
        officialVacationPay: {title:'اجازات رسمية', formula:'[officialVacationHours] * [rate] * 2'},
        vacationBonus: {title:'مكافأة أجازات', formula:'Math.max(0, 600 - Math.min([vacationDays], 2) * 300)'},
        absenceDeduction: {title:'غياب', formula:'[absentDays] * [rate] * 8'},
        deductions: {title:'المستقطع', formula:'[غياب] + [سلفة] + [تأمينات]'},
        total: {title:'المجموع', formula:'[basicSalary] + [incentives] + [regularityBonus] + [meals] + [overtimePay] + [officialVacationPay] + [vacationBonus] - [deductions]'}
      };
      Object.entries(wantedRules).forEach(([id, rule])=>{
        let col = columns.find(c => c && c.id === id);
        if(!col){ col = {id, title:rule.title, visible:true, isBuiltIn:false, type:'formula', mode:'formula', userDefinedFormula:true, formula:rule.formula}; columns.splice(Math.max(columns.length-1,0),0,col); }
        else if(!formulaRulesApplied){ col.title=rule.title; col.mode='formula'; col.type='formula'; col.userDefinedFormula=true; col.formula=rule.formula; }
      });
      // انتظام must always start at 1,000 for the selected payroll month.
      // Older saved browser configurations may already have the formula-rules
      // migration flag while retaining an outdated/custom formula, so enforce
      // this built-in default on every load.
      const regularityColumn = columns.find(c => c && c.id === 'regularityBonus');
      if (regularityColumn) {
        regularityColumn.title = 'انتظام';
        regularityColumn.type = 'formula';
        regularityColumn.mode = 'formula';
        regularityColumn.userDefinedFormula = true;
        regularityColumn.formula = 'Math.max(0, 1000 - Math.min(Number([absentDays]) || 0, 2) * 500)';
      }
      // المجموع = all earning columns minus المستقطع (which already contains غياب + سلفة + تأمينات).
      // Enforced on every load so older saved configurations pick it up too.
      const totalColumn = columns.find(c => c && c.id === 'total');
      if (totalColumn) {
        totalColumn.type = 'formula';
        totalColumn.mode = 'formula';
        totalColumn.userDefinedFormula = true;
        totalColumn.formula = '[basicSalary] + [incentives] + [regularityBonus] + [meals] + [overtimePay] + [officialVacationPay] + [vacationBonus] - [deductions]';
      }
      if(!formulaRulesApplied){ try { localStorage.setItem(PAYTRACK_FORMULA_RULES_APPLIED, '1'); } catch(_) {} }
      columns.forEach(c=>{ if(!c || c.id==='index' || c.id==='actions')return; if(!c.mode)c.mode=(c.type==='formula'?'formula':'manual'); });

      try {
        const sh=JSON.parse(localStorage.getItem('paytrack_shared_state_v2')||'null');
        if(sh&&Array.isArray(sh.employees)&&!Array.isArray(loadedTables)) employees=sh.employees;
      } catch(_) {}
      // Finish migrating old browser-shared records after any legacy state import.
      if (migratedLegacyIncentives) employees.forEach(e => {
        if (!e.customData) e.customData = {};
        if (!Object.prototype.hasOwnProperty.call(e.customData, 'incentives') && Object.prototype.hasOwnProperty.call(e.customData, 'rate')) e.customData.incentives = e.customData.rate;
        if (e.rate != null && String(e.rate) === String(e.customData.rate ?? '')) e.rate = 0;
        delete e.customData.rate;
      });

      renderPaytrackTableSelector();
      if (savedCurr) {
        currencySymbol = savedCurr === '$' ? 'LE' : savedCurr;
        document.getElementById('currency-symbol').value = currencySymbol;
      }
      if (savedTax) {
        taxRate = parseFloat(savedTax);
        document.getElementById('tax-rate-input').value = taxRate * 100;
        document.getElementById('tax-stat-label').textContent = `Total Taxes (${(taxRate * 100).toFixed(0)}%)`;
      }
      if (savedMonth) {
        selectedPayrollMonth = savedMonth;
      }
    }

    function saveAllData(options = {}) {
      syncActivePaytrackTable();
      localStorage.setItem(PAYTRACK_TABLES_KEY, JSON.stringify(paytrackTables));
      localStorage.setItem('paytrack_active_table_v1', activePaytrackTableId);
      localStorage.setItem('paytrack_employees', JSON.stringify(employees));
      localStorage.setItem('paytrack_columns', JSON.stringify(columns));
      localStorage.setItem('paytrack_currency', currencySymbol);
      localStorage.setItem('paytrack_tax', taxRate);
      localStorage.setItem('paytrack_selected_month', selectedPayrollMonth);
      if (!options.silentSync && typeof window.payTrackPublishState === 'function') window.payTrackPublishState();
      if (!options.silent) showToast("Data successfully saved to browser storage!", "success");
    }

    function showToast(message, type = "success") {
      const container = document.getElementById('toast-container');
      const toast = document.createElement('div');
      toast.className = `px-4 py-3 rounded-lg shadow-lg text-white text-sm font-medium transition transform translate-y-2 opacity-0 flex items-center gap-2 ${type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'}`;
      toast.innerHTML = `<i data-lucide="${type === 'success' ? 'check-circle' : 'alert-circle'}" class="w-4 h-4"></i> <span>${message}</span>`;
      container.appendChild(toast);
      lucide.createIcons();

      setTimeout(() => {
        toast.classList.remove('translate-y-2', 'opacity-0');
      }, 10);

      setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => toast.remove(), 300);
      }, 3000);
    }

    function togglePrintToolsMenu() {
      const menu = document.getElementById('print-tools-menu');
      const button = document.getElementById('print-tools-menu-button');
      if (!menu || !button) return;
      const willOpen = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !willOpen);
      button.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }

    function togglePayrollMenu(force) {
      const m = document.getElementById('payroll-menu'), b = document.getElementById('payroll-menu-button');
      if (!m) return;
      const open = typeof force === 'boolean' ? force : m.classList.contains('hidden');
      m.classList.toggle('hidden', !open);
      if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    document.addEventListener('click', function(e) {
      const w = document.getElementById('payroll-menu-wrap'); if (!w) return;
      if (!w.contains(e.target)) { togglePayrollMenu(false); return; }
      const btn = e.target.closest && e.target.closest('#payroll-menu button');
      if (btn) setTimeout(() => togglePayrollMenu(false), 0);
    });
    document.addEventListener('keydown', function(e) { if (e.key === 'Escape') togglePayrollMenu(false); });

    function closePrintToolsMenu() {
      const menu = document.getElementById('print-tools-menu');
      const button = document.getElementById('print-tools-menu-button');
      if (menu) menu.classList.add('hidden');
      if (button) button.setAttribute('aria-expanded', 'false');
    }

    document.addEventListener('click', function(event) {
      const wrap = document.getElementById('print-tools-menu-wrap');
      if (wrap && !wrap.contains(event.target)) closePrintToolsMenu();
    });
    document.addEventListener('keydown', function(event) {
      if (event.key === 'Escape') closePrintToolsMenu();
    });

    function sideWanted() { try { return localStorage.getItem('paytrack_side_closed') !== '1'; } catch (_) { return true; } }
    function applySidebar(open) {
      const a = document.querySelector('aside'); if (a) a.style.display = open ? '' : 'none';
      const b = document.getElementById('side-toggle');
      if (b) { b.style.left = open ? '244px' : '8px'; b.textContent = open ? '‹' : '›'; b.title = open ? 'Close menu' : 'Open menu'; }
    }
    function toggleSidebar() {
      const a = document.querySelector('aside');
      const open = a && a.style.display === 'none';
      applySidebar(open);
      try { localStorage.setItem('paytrack_side_closed', open ? '0' : '1'); } catch (_) {}
    }
    // Weaver production is saved locally by month/date/employee and is included in the monthly payroll print summary.
    const WEAVER_PRODUCTION_KEY = 'mama_nour_weaver_production_v1';
    function weaverProductionLoad() {
      try { const d = JSON.parse(localStorage.getItem(WEAVER_PRODUCTION_KEY) || '{}'); return d && typeof d === 'object' ? d : {}; }
      catch (_) { return {}; }
    }
    function weaverProductionSave(data) {
      try { localStorage.setItem(WEAVER_PRODUCTION_KEY, JSON.stringify(data || {})); } catch (_) {}
    }
    function weaverDateToday() {
      const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    }
    function weaverProductionRecord(v){if(v&&typeof v==='object')return{bont:Number(v.bont)||0,overtimeHours:Number(v.overtimeHours)||0,overtimeBont:Number(v.overtimeBont)||0,machine:String(v.machine||'')};return{bont:Number(v)||0,overtimeHours:0,overtimeBont:0,machine:''};}
    function isWeaverEmployee(emp){
      const role=String(emp&&(emp.role||emp.position||emp.jobTitle)||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
      return /weav/.test(role) || /نساج/.test(role);
    }
    function renderWeaverProduction(){
      const di=document.getElementById('weaver-date');if(!di)return;if(!di.value)di.value=weaverDateToday();
      const sel=document.getElementById('weaver-employee'),active=(employees||[]).filter(e=>e&&e.name&&isWeaverEmployee(e));
      if(sel){const prev=sel.value;sel.innerHTML=active.map(e=>'<option value="'+String(e.id)+'">'+billEsc(e.name)+'</option>').join('');if(active.some(e=>String(e.id)===prev))sel.value=prev;}
      const date=di.value,month=date.slice(0,7),data=weaverProductionLoad(),tbody=document.getElementById('weaver-production-rows');if(!tbody)return;
      tbody.innerHTML=active.map(emp=>{const id=String(emp.id),d=weaverProductionRecord(data[date+'|'+id]),m=Object.entries(data).reduce((a,[k,v])=>{if(k.startsWith(month+'-')&&k.endsWith('|'+id)){const r=weaverProductionRecord(v);a.b+=r.bont;a.h+=r.overtimeHours;a.x+=r.overtimeBont;}return a;},{b:0,h:0,x:0});
      return '<tr class="border-t border-slate-100"><td class="p-3 font-semibold">'+billEsc(emp.name)+'</td><td class="p-3 text-center">'+billEsc(d.machine||'—')+'</td><td class="p-3 text-center">'+d.bont+'</td><td class="p-3 text-center">'+d.overtimeHours+'</td><td class="p-3 text-center">'+d.overtimeBont+'</td><td class="p-3 text-center font-bold">'+m.b+'</td><td class="p-3 text-center font-bold">'+m.h+'</td><td class="p-3 text-center font-bold">'+m.x+'</td></tr>';}).join('')||'<tr><td colspan="8">No employees found.</td></tr>';
    }
    function saveWeaverProduction(){
      const date=document.getElementById('weaver-date').value,id=document.getElementById('weaver-employee').value,count=document.getElementById('weaver-count'),machine=document.getElementById('weaver-machine').value.trim(),hours=Number(document.getElementById('weaver-overtime-hours').value||0),extra=Number(document.getElementById('weaver-overtime-bont').value||0),bont=Number(count.value);
      if(!date||!id||count.value.trim()===''||!machine||![bont,hours,extra].every(Number.isFinite)||bont<0||hours<0||extra<0){showToast('Choose employee and machine; enter valid production and overtime.','error');return;}
      const data=weaverProductionLoad();data[date+'|'+id]={bont,overtimeHours:hours,overtimeBont:extra,machine};weaverProductionSave(data);count.value='';document.getElementById('weaver-overtime-hours').value='0';document.getElementById('weaver-overtime-bont').value='0';document.getElementById('weaver-save-status').textContent='Saved locally.';renderWeaverProduction();showToast('Weaver production saved.','success');
    }
    function weaverProductionMonthTotals(month){
      const data=weaverProductionLoad(),t={};Object.entries(data).forEach(([k,v])=>{if(!k.startsWith(month+'-'))return;const id=k.split('|')[1],emp=(employees||[]).find(e=>String(e.id)===id);if(!emp||!isWeaverEmployee(emp))return;if(!t[id])t[id]={name:emp.name||'Employee',total:0,overtimeHours:0,overtimeBont:0,machines:new Set()};const r=weaverProductionRecord(v);t[id].total+=r.bont;t[id].overtimeHours+=r.overtimeHours;t[id].overtimeBont+=r.overtimeBont;if(r.machine)t[id].machines.add(r.machine);});
      return Object.values(t).map(r=>({...r,machines:Array.from(r.machines).join(', ')})).sort((a,b)=>a.name.localeCompare(b.name));
    }

        function switchTab(tab) {
      const views = {
        home: document.getElementById('home-view'),
        staff: document.getElementById('staff-view'),
        bill: document.getElementById('bill-view'),
        payroll: document.getElementById('payroll-view'),
        'weaver-production': document.getElementById('weaver-production-view'),
        attendance: document.getElementById('attendance-view'),
        'column-reasons': document.getElementById('column-reasons-view')
      };
      const navs = {
        home: document.getElementById('nav-home'),
        staff: document.getElementById('nav-staff'),
        payroll: document.getElementById('nav-payroll'),
        attendance: document.getElementById('nav-attendance'),
        'column-reasons': document.getElementById('nav-column-reasons')
      };
      if (!views[tab]) tab = 'payroll';
      if (tab === 'bill') applySidebar(false); else applySidebar(sideWanted());
      Object.entries(views).forEach(([key, view]) => {
        if (view) view.classList.toggle('hidden', key !== tab);
      });
      Object.entries(navs).forEach(([key, nav]) => {
        if (!nav) return;
        const isSub = key === 'attendance' || key === 'column-reasons';
        const pad = isSub ? 'px-4 py-2.5 text-sm' : 'px-4 py-3';
        nav.className = key === tab
          ? 'w-full flex items-center gap-3 ' + pad + ' bg-blue-600 text-white rounded-lg font-medium shadow-sm transition'
          : 'w-full flex items-center gap-3 ' + pad + ' text-slate-400 hover:bg-slate-800 hover:text-white rounded-lg font-medium transition';
      });
      const submenu = document.getElementById('payroll-submenu');
      if (submenu) submenu.classList.toggle('hidden', tab === 'home' || tab === 'staff' || tab === 'bill');
      document.body.classList.toggle('on-home', tab === 'home');
      const topBar = document.getElementById('top-bar');
      if (topBar) topBar.classList.toggle('hidden', tab === 'home' || tab === 'staff' || tab === 'bill');
      if (tab === 'home' && typeof renderHomeMonths === 'function') renderHomeMonths();
      if (tab === 'staff' && typeof renderStaff === 'function') renderStaff();
      if (tab === 'bill' && typeof renderBill === 'function') renderBill();
      if (tab === 'weaver-production') renderWeaverProduction();
      if (tab === 'column-reasons') renderColumnReasons();
    }

    // ---- Home page: one PDF button per month ----
    function homeMonthList() {
      const months = new Set();
      // Only months that actually exist (have attendance, cars or bills) plus the current month.
      months.add(getCurrentMonthStr());
      Object.keys(weaverProductionLoad()).forEach(k => { const m = k.slice(0,7); if (/^\\d{4}-\\d{2}$/.test(m)) months.add(m); });
      const add = d => { const k = String(d).slice(0, 7); if (/^\d{4}-\d{2}$/.test(k)) months.add(k); };
      (employees || []).forEach(emp => Object.keys((emp && emp.dailyLogs) || {}).forEach(add));
      const arch = getAttendanceArchive();
      Object.values(arch).forEach(byDate => Object.keys(byDate || {}).forEach(add));
      try { carsLogLoad().forEach(add); } catch (_) {}
      try { (billLoad().bills || []).forEach(b => add(b && b.date)); } catch (_) {}
      return Array.from(months).sort().reverse();
    }

    const homeUploadedPdfs = [];
    function renderHomeMonths() {
      if (typeof renderHomeCars === 'function') renderHomeCars();
      const gallery = document.getElementById('paytrack-home-pdf-gallery');
      if (!gallery) return;
      const names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      gallery.innerHTML = '';
      homeUploadedPdfs.forEach(f => gallery.appendChild(homeUploadCard(f)));
      homeMonthList().forEach(mo => {
        const [y, m] = mo.split('-');
        const card = document.createElement('article');
        card.className = 'rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm';
        card.innerHTML =
          '<div class="h-40 bg-slate-50 border-b border-slate-200 flex items-center justify-center"><div class="w-20 h-24 bg-white border border-slate-200 rounded-md shadow-sm flex flex-col items-center justify-center text-red-500"><i data-lucide="file-text" class="w-8 h-8"></i><span class="text-[10px] font-bold mt-1">REPORT</span></div></div>' +
          '<div class="p-4"><h3 class="font-semibold text-slate-800 text-sm">' + names[Number(m) - 1] + ' ' + y + '</h3>' +
          '<p class="text-xs text-slate-500 mt-1">Monthly payroll report</p>' +
          '<div class="flex gap-2 mt-4"><button type="button" class="bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-3 py-2 text-xs font-semibold" onclick="homePrintMonthPdf(\'' + mo + '\')">Open / Save PDF</button></div></div>';
        gallery.appendChild(card);
      });
      try { if (window.lucide && window.lucide.createIcons) window.lucide.createIcons(); } catch (_) {}
    }

    function homeUploadCard(f) {
      const card = document.createElement('article');
      card.className = 'rounded-xl border border-slate-200 bg-white p-4';
      const title = document.createElement('h3');
      title.className = 'font-semibold text-slate-800 text-sm';
      title.textContent = f.name;
      const open = document.createElement('button');
      open.className = 'mt-3 bg-blue-600 text-white rounded-lg px-3 py-2 text-xs font-semibold';
      open.textContent = 'Open PDF';
      open.onclick = () => window.open(f.url, '_blank', 'noopener');
      card.append(title, open);
      return card;
    }

    (function () {
      const input = document.getElementById('paytrack-home-pdf-input');
      if (!input) return;
      input.addEventListener('change', function () {
        Array.from(input.files || []).forEach(file => {
          if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return;
          homeUploadedPdfs.unshift({ name: file.name, url: URL.createObjectURL(file) });
        });
        input.value = '';
        renderHomeMonths();
      });
    })();

    // Opens the print dialog for that month's payroll table (choose "Save as PDF").
    function homePrintMonthPdf(month) {
      const previous = selectedPayrollMonth;
      const wasHidden = document.getElementById('payroll-view')?.classList.contains('hidden');
      try {
        selectedPayrollMonth = month;
        render();
        printPayrollSheet();
      } finally {
        selectedPayrollMonth = previous;
        setTimeout(() => { try { render(); } catch (_) {} }, 1500);
      }
    }

    // ---- Employees directory (current + former staff) ----
    const STAFF_KEY = 'paytrack_staff_directory_v1';
    let staffFilter = 'all';

    function staffLoad() {
      try { const v = JSON.parse(localStorage.getItem(STAFF_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; }
    }
    function staffSave(data) { try { localStorage.setItem(STAFF_KEY, JSON.stringify(data)); } catch (_) {} }
    function staffEsc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

    function staffRows() {
      const data = staffLoad();
      const live = new Map();
      try { syncActivePaytrackTable(); } catch (_) {}
      const roles = new Map();
      const add = e => { if (e && e.id != null && !live.has('e:' + e.id)) { live.set('e:' + e.id, e.name || ''); roles.set('e:' + e.id, e.role || ''); } };
      (paytrackTables || []).forEach(t => (t.employees || []).forEach(add));
      (employees || []).forEach(add);
      const rows = [];
      live.forEach((name, key) => {
        const d = data[key] || {};
        rows.push({ key, name, position: d.position != null ? d.position : (roles.get(key) || ''), status: d.status === 'left' ? 'left' : 'working', started: d.started || '', hasCv: !!d.hasCv, phone: d.phone || '', rating: d.rating || 0, reason: d.reason || '', former: false });
      });
      Object.entries(data).forEach(([key, d]) => {
        if (live.has(key)) return;
        // Former employees added by hand, or payroll employees that were later removed.
        rows.push({ key, name: d.name || '(unnamed)', position: d.position || '', status: 'left', started: d.started || '', hasCv: !!d.hasCv, phone: d.phone || '', rating: d.rating || 0, reason: d.reason || '', former: true });
      });
      // keep a name snapshot for payroll employees so they stay listed if removed from payroll later
      let changed = false;
      live.forEach((name, key) => { if (data[key] && data[key].name !== name) { data[key].name = name; changed = true; } });
      if (changed) staffSave(data);
      return rows;
    }

    function staffSetFilter(f) { staffFilter = f; renderStaff(); }

    function renderStaff() {
      const body = document.getElementById('staff-table-body');
      if (!body) return;
      document.querySelectorAll('#staff-filter button').forEach(b => {
        const on = b.getAttribute('data-f') === staffFilter;
        b.className = 'px-3 py-2' + (b.getAttribute('data-f') !== 'all' ? ' border-l border-slate-300' : '') + (on ? ' bg-blue-600 text-white' : ' bg-white text-slate-700 hover:bg-slate-50');
      });
      const rows = staffRows().filter(r => staffFilter === 'all' || r.status === staffFilter);
      if (!rows.length) { body.innerHTML = '<tr><td colspan="9" class="px-4 py-8 text-center text-slate-500">No employees to show.</td></tr>'; return; }
      body.innerHTML = rows.map((r, i) => {
        const k = staffEsc(r.key);
        const stars = [1,2,3,4,5].map(n => '<button type="button" onclick="staffSetRating(\'' + k + '\',' + n + ')" class="text-xl leading-none ' + (n <= r.rating ? 'text-amber-400' : 'text-slate-300') + '" title="' + n + ' / 5">&#9733;</button>').join('');
        const left = r.status === 'left';
        return '<tr>' +
          '<td class="px-4 py-3 text-slate-500">' + (i + 1) + '</td>' +
          '<td class="px-4 py-3 font-semibold"><button type="button" onclick="cvOpen(\'' + k + '\')" class="text-blue-700 hover:underline text-start" title="Open CV &amp; notes">' + staffEsc(r.name) + '</button>' + (r.hasCv ? ' <span title="CV attached">&#128206;</span>' : '') + '</td>' +
          '<td class="px-4 py-3"><input type="text" class="w-44 border border-slate-300 rounded px-2 py-1 text-sm" placeholder="Position" value="' + staffEsc(r.position) + '" onchange="staffSetPosition(\'' + k + '\',this.value)"></td>' +
          '<td class="px-4 py-3"><input type="date" class="border border-slate-300 rounded px-2 py-1 text-sm" value="' + staffEsc(r.started) + '" onchange="staffSetField(\'' + k + '\',\'started\',this.value)"></td>' +
          '<td class="px-4 py-3"><select class="border border-slate-300 rounded px-2 py-1 text-xs font-semibold ' + (left ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700') + '" onchange="staffSetStatus(\'' + k + '\',this.value)"' + (r.former ? ' disabled' : '') + '><option value="working"' + (left ? '' : ' selected') + '>Working</option><option value="left"' + (left ? ' selected' : '') + '>Left</option></select></td>' +
          '<td class="px-4 py-3"><input type="tel" dir="ltr" class="w-40 border border-slate-300 rounded px-2 py-1 text-sm" placeholder="Telephone" value="' + staffEsc(r.phone) + '" onchange="staffSetField(\'' + k + '\',\'phone\',this.value)"></td>' +
          '<td class="px-4 py-3 whitespace-nowrap">' + stars + '</td>' +
          '<td class="px-4 py-3"><input type="text" class="w-64 border border-slate-300 rounded px-2 py-1 text-sm" placeholder="' + (left ? 'Reason for leaving' : '—') + '" value="' + staffEsc(r.reason) + '"' + (left ? '' : ' disabled') + ' onchange="staffSetField(\'' + k + '\',\'reason\',this.value)"></td>' +
          '<td class="px-4 py-3">' + (r.former ? '<button type="button" class="text-rose-600 text-xs font-bold hover:underline" onclick="staffRemove(\'' + k + '\')">Remove</button>' : '') + '</td>' +
          '</tr>';
      }).join('');
    }

    function shareStaffDatabaseAsPdf() {
      const rows = staffRows().filter(r => staffFilter === 'all' || r.status === staffFilter);
      const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
      const body = rows.map((r, i) => '<tr><td>'+(i+1)+'</td><td>'+esc(r.name)+'</td><td>'+esc(r.position)+'</td><td>'+esc(r.started)+'</td><td>'+(r.status === 'left' ? 'Left' : 'Working')+'</td><td>'+esc(r.phone)+'</td><td>'+('★'.repeat(Math.max(0,Math.min(5,Number(r.rating)||0))))+'☆'.repeat(5-Math.max(0,Math.min(5,Number(r.rating)||0)))+'</td><td>'+esc(r.reason)+'</td></tr>').join('');
      __shareAt = Date.now();
      const fr = document.createElement('iframe');
      fr.setAttribute('aria-hidden', 'true');
      fr.style.cssText = 'position:fixed;left:-20000px;top:0;width:1000px;height:900px;border:0;visibility:hidden';
      document.body.appendChild(fr);
      fr.contentDocument.open(); fr.contentDocument.write('<!doctype html><html><head><meta charset="utf-8"><title>Employee Database</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,Tahoma,sans-serif;color:#111}h1{text-align:center}table{width:100%;border-collapse:collapse}th,td{border:1px solid #64748b;padding:8px;text-align:center;font-size:10pt}th{background:#eef2f7;font-weight:700}tr{break-inside:avoid}</style></head><body><h1>Employee Database</h1><table><thead><tr><th>#</th><th>Name</th><th>Position</th><th>Started</th><th>Status</th><th>Telephone</th><th>Rating</th><th>Why they left</th></tr></thead><tbody>'+ (body || '<tr><td colspan="8">No employees to show.</td></tr>') +'</tbody></table></body></html>'); fr.contentDocument.close();
      setTimeout(() => { try { outputDoc(fr.contentWindow, () => { if (fr.parentNode) fr.remove(); }); } catch (e) { fr.remove(); alert('Unable to create the PDF.'); } }, 250);
    }

    function staffUpdate(key, patch) {
      const data = staffLoad();
      const name = staffRows().find(r => r.key === key)?.name;
      data[key] = Object.assign({ name }, data[key] || {}, patch);
      staffSave(data);
    }
    function staffSetField(key, field, value) { staffUpdate(key, { [field]: String(value).trim() }); }
    function staffSetPosition(key, value) {
      const v = String(value).trim();
      staffUpdate(key, { position: v });
      // keep the payroll/attendance job title in sync for current employees
      if (key.startsWith('e:')) {
        const id = key.slice(2);
        const sync = e => { if (e && String(e.id) === id) e.role = v; };
        (employees || []).forEach(sync);
        (paytrackTables || []).forEach(t => (t.employees || []).forEach(sync));
        try { saveAllData({silent:true}); } catch (_) {}
      }
    }

    // ---- Employee CV + notes (PDF stored in this browser's IndexedDB, notes in the staff directory) ----
    let cvKey = null, cvUrl = null, cvNotesTimer = null;
    function cvDb() {
      return new Promise((res, rej) => {
        const r = indexedDB.open('paytrack_cv_v1', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('files');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    }
    async function cvDbGet(k) { const db = await cvDb(); return new Promise((res, rej) => { const q = db.transaction('files').objectStore('files').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); }); }
    async function cvDbPut(k, v) { const db = await cvDb(); return new Promise((res, rej) => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
    async function cvDbDel(k) { const db = await cvDb(); return new Promise((res, rej) => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').delete(k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
    async function cvOpen(key) {
      cvKey = key;
      const row = staffRows().find(r => r.key === key) || { name: '' };
      const d = staffLoad()[key] || {};
      document.getElementById('cv-name').textContent = row.name;
      document.getElementById('cv-sub').textContent = [row.position, row.started ? 'Started: ' + row.started : ''].filter(Boolean).join('  ·  ');
      document.getElementById('cv-notes').value = d.notes || '';
      document.getElementById('cv-saved').textContent = '';
      document.getElementById('cv-modal').classList.remove('hidden');
      await cvRefreshFile();
    }
    async function cvRefreshFile() {
      const info = document.getElementById('cv-file-info'), prev = document.getElementById('cv-preview');
      const ob = document.getElementById('cv-open-btn'), rb = document.getElementById('cv-remove-btn');
      if (cvUrl) { URL.revokeObjectURL(cvUrl); cvUrl = null; }
      prev.classList.add('hidden'); prev.removeAttribute('src'); ob.classList.add('hidden'); rb.classList.add('hidden');
      let rec = null; try { rec = await cvDbGet(cvKey); } catch (_) { info.textContent = 'File storage is not available in this browser.'; return; }
      if (!rec) { info.textContent = 'No CV attached.'; return; }
      cvUrl = URL.createObjectURL(new Blob([rec.data], { type: 'application/pdf' }));
      info.textContent = rec.name + ' (' + Math.round(rec.data.size / 1024 || (rec.data.byteLength || 0) / 1024) + ' KB)';
      prev.src = cvUrl; prev.classList.remove('hidden'); ob.classList.remove('hidden'); rb.classList.remove('hidden');
    }
    async function cvPickFile(inp) {
      const f = inp.files && inp.files[0]; inp.value = '';
      if (!f || !cvKey) return;
      if (!/pdf$/i.test(f.name) && f.type !== 'application/pdf') { showToast('Please choose a PDF file.', 'error'); return; }
      try {
        await cvDbPut(cvKey, { name: f.name, data: f });
        staffUpdate(cvKey, { hasCv: true });
        await cvRefreshFile(); renderStaff(); showToast('CV saved.', 'success');
      } catch (e) { showToast('Could not save the file in this browser.', 'error'); }
    }
    function cvOpenFile() { if (cvUrl) window.open(cvUrl, '_blank'); }
    async function cvRemoveFile() {
      if (!confirm('Remove the CV file?')) return;
      try { await cvDbDel(cvKey); } catch (_) {}
      staffUpdate(cvKey, { hasCv: false });
      await cvRefreshFile(); renderStaff();
    }
    function cvNotesChanged() {
      const l = document.getElementById('cv-saved'); l.textContent = 'Saving…';
      clearTimeout(cvNotesTimer);
      cvNotesTimer = setTimeout(() => { if (cvKey) { staffUpdate(cvKey, { notes: document.getElementById('cv-notes').value }); l.textContent = 'Saved ✓'; } }, 400);
    }
    function cvClose() {
      if (cvNotesTimer) { clearTimeout(cvNotesTimer); if (cvKey) staffUpdate(cvKey, { notes: document.getElementById('cv-notes').value }); }
      cvNotesTimer = null;
      document.getElementById('cv-modal').classList.add('hidden');
      if (cvUrl) { URL.revokeObjectURL(cvUrl); cvUrl = null; }
      cvKey = null;
    }
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && cvKey) cvClose(); });
    function staffSetStatus(key, value) { staffUpdate(key, { status: value }); renderStaff(); }
    function staffSetRating(key, n) {
      const cur = (staffLoad()[key] || {}).rating || 0;
      staffUpdate(key, { rating: cur === n ? 0 : n });
      renderStaff();
    }
    function staffAddFormer() {
      const name = (prompt('Name of the former employee:') || '').trim();
      if (!name) return;
      const data = staffLoad();
      data['f:' + Date.now()] = { name, status: 'left', phone: '', rating: 0, reason: '', started: '', notes: '' };
      staffSave(data);
      staffFilter = staffFilter === 'working' ? 'all' : staffFilter;
      renderStaff();
    }
    function staffRemove(key) {
      if (!confirm('Remove this person from the list?')) return;
      const data = staffLoad(); delete data[key]; staffSave(data); renderStaff();
    }
    // The site opens on the Home page.
    switchTab('home');

    // Search is deliberately isolated from the full application renderer.
    // Typing should update only the payroll rows, not rebuild attendance,
    // employee-rate panels, formula explanations, and every dashboard section.
    let globalSearchTimer = 0;
    let globalSearchIndex = new Map();
    let globalSearchRenderFrame = 0;

    function rebuildGlobalSearchIndex() {
      globalSearchIndex = new Map();
      (employees || []).forEach(emp => {
        const parts = [
          emp && emp.name,
          emp && emp.role,
          emp && emp.hours,
          ...Object.values((emp && emp.customData) || {})
        ];
        globalSearchIndex.set(emp && emp.id, parts
          .map(v => String(v == null ? '' : v).toLocaleLowerCase())
          .join(' '));
      });
    }

    function handleGlobalSearch(query) {
      globalSearchQuery = String(query || '').toLocaleLowerCase().trim();
      if (globalSearchTimer) clearTimeout(globalSearchTimer);
      globalSearchTimer = setTimeout(() => {
        globalSearchTimer = 0;
        if (globalSearchRenderFrame) cancelAnimationFrame(globalSearchRenderFrame);
        globalSearchRenderFrame = requestAnimationFrame(() => {
          globalSearchRenderFrame = 0;
          try { renderPayrollTable(); } catch (err) { console.error('Payroll search render failed:', err); }
        });
      }, 45);
    }

    function handleAttendanceSearch(query) {
      attendanceSearchQuery = String(query || '').toLocaleLowerCase().trim();
      if (attendanceSearchTimer) clearTimeout(attendanceSearchTimer);
      attendanceSearchTimer = setTimeout(() => {
        attendanceSearchTimer = 0;
        if (attendanceSearchFrame) cancelAnimationFrame(attendanceSearchFrame);
        attendanceSearchFrame = requestAnimationFrame(() => {
          attendanceSearchFrame = 0;
          try { renderAttendanceTable(); } catch (err) { console.error('Attendance search render failed:', err); }
        });
      }, 45);
    }

    function matchesAttendanceSearch(emp) {
      if (!matchesSearch(emp)) return false;
      if (!attendanceSearchQuery) return true;
      let indexed = globalSearchIndex.get(emp && emp.id);
      if (indexed === undefined) {
        const parts = [emp && emp.name, emp && emp.role, emp && emp.hours,
          ...Object.values((emp && emp.customData) || {})];
        indexed = parts.map(v => String(v == null ? '' : v).toLocaleLowerCase()).join(' ');
        globalSearchIndex.set(emp && emp.id, indexed);
      }
      return indexed.includes(attendanceSearchQuery);
    }

    function changePayrollMonth(newMonth) {
      if (!newMonth) return;
      selectedPayrollMonth = newMonth;
      localStorage.setItem('paytrack_selected_month', selectedPayrollMonth);
      resetAttendanceForNewMonth();
      render();
      showToast(`Switched payroll cycle to ${newMonth}`, 'success');
    }

    function toggleModal(show) {
      const modal = document.getElementById('payroll-modal');
      if (show) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        renderDynamicFormFields();
      } else {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        document.getElementById('payroll-form').reset();
      }
    }

    function toggleColumnsModal(show) {
      const modal = document.getElementById('columns-modal');
      if (show) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        renderColumnsList();
      } else {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        render();
      }
    }

    function toggleMonthlyModal(show) {
      const modal = document.getElementById('monthly-modal');
      if (show) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        renderMonthlyGrid();
      } else {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        render();
      }
    }

    function toggleFormulaInputVisibility() {
      const type = document.getElementById('new-column-type').value;
      const container = document.getElementById('formula-input-container');
      if (type === 'formula') {
        container.classList.remove('hidden');
      } else {
        container.classList.add('hidden');
      }
    }

    function insertVariable(variable) {
      const formulaInput = document.getElementById('new-column-formula');
      formulaInput.value += variable;
      formulaInput.focus();
    }

    function renderDynamicFormFields() {
      const container = document.getElementById('dynamic-form-fields');
      container.innerHTML = '';
      columns.filter(col => !col.isBuiltIn && col.type === 'text' && !['rate','overtimeRate','regularHours'].includes(col.id)).forEach(col => {
        container.innerHTML += `
          <div>
            <label class="block text-xs font-semibold text-slate-600 uppercase mb-1">${col.title}</label>
            <input type="text" data-custom-field="${col.id}" value="${col.id === 'regularHours' ? '8' : ''}" placeholder="Enter ${col.title}" class="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none">
          </div>
        `;
      });
    }

    function handleEmployeeSubmit(event) {
      event.preventDefault();
      const name = document.getElementById('input-name').value.trim();
      const role = document.getElementById('input-role').value.trim();

      // Payroll values are defined by payroll columns. There is deliberately no
      // automatic hours × rate, overtime-rate, tax, gross, net, or bonus math here.
      const customData = { basicSalary: 0, incentives: 0, advance: 0, insurance: 0 };
      document.querySelectorAll('[data-custom-field]').forEach(input => {
        customData[input.getAttribute('data-custom-field')] = input.value;
      });

      const newEmp = {
        id: Date.now(),
        name,
        role,
        hours: Number(customData.hours) || 0,
        baseHours: 0,
        rate: Number(customData.rate) || 0,
        overtimeRate: Number(customData.overtimeRate) || 0,
        regularHours: Number(customData.regularHours) || 8,
        dailyLogs: generateNewEmployeeDailyLogs(),
        attendanceStartsBlank: true,
        customData
      };

      employees.push(newEmp);
      toggleModal(false);
      render();
      saveAllData();
      showToast(`Employee ${name} added successfully and synced to the Attendance Portal!`, 'success');
    }

    function deleteEmployee(id) {
      employees = employees.filter(e => e.id !== id);
      render();
      saveAllData();
      showToast('Employee removed successfully and synced to the Attendance Portal.', 'success');
    }

    function addNewColumn() {
      const title = document.getElementById('new-column-title').value.trim();
      const type = document.getElementById('new-column-type').value;
      const formula = document.getElementById('new-column-formula').value.trim();

      if (!title) {
        showToast('Please enter a column title.', 'error');
        return;
      }

      const id = 'col_' + Math.random().toString(36).substring(2, 9);
      const newCol = {
        id,
        title,
        visible: true,
        isBuiltIn: false,
        type,
        mode: type === 'formula' ? 'formula' : 'manual',
        userDefinedFormula: type === 'formula',
        formula: type === 'formula' ? formula : undefined
      };

      columns.push(newCol);
      saveAllData({silent:true});
      document.getElementById('new-column-title').value = '';
      document.getElementById('new-column-formula').value = '';
      renderColumnsList();
      if(typeof window.paytrackRefreshFormulaVariables === 'function') window.paytrackRefreshFormulaVariables();
      showToast(`Custom column "${title}" created!`, 'success');
    }

    function deleteColumn(id) {
      columns = columns.filter(col => col.id !== id);
      saveAllData({silent:true});
      renderColumnsList();
      showToast('Column deleted.', 'success');
    }

    function toggleColumnVisibility(id) {
      const col = columns.find(c => c.id === id);
      if (col) {
        col.visible = !col.visible;
        renderColumnsList();
        saveAllData({silent:true});
      }
    }

    function updateColumnTitle(id, newTitle) {
      const col = columns.find(c => c.id === id);
      if (col && newTitle.trim()) {
        col.title = newTitle.trim();
        saveAllData({silent:true});
      }
    }

    function resetColumnsToDefault() {
      columns = JSON.parse(JSON.stringify(DEFAULT_COLUMNS));
      saveAllData({silent:true});
      renderColumnsList();
      showToast('Columns reset to default configuration.', 'success');
    }

    function renderColumnsList() {
      const container = document.getElementById('columns-list');
      container.innerHTML = '';
      columns.forEach(col => {
        container.innerHTML += `
          <div class="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-lg gap-3">
            <div class="flex items-center gap-2 flex-1">
              <input type="checkbox" ${col.visible ? 'checked' : ''} onchange="toggleColumnVisibility('${col.id}')" class="w-4 h-4 text-blue-600 rounded">
              <input type="text" value="${col.title}" onchange="updateColumnTitle('${col.id}', this.value)" class="bg-white border border-slate-300 rounded px-2 py-1 text-sm font-medium w-full max-w-xs">
              <span class="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">${col.type}</span>
            </div>
            ${!col.isBuiltIn ? `<button onclick="deleteColumn('${col.id}')" class="text-rose-500 hover:text-rose-700 p-1"><i data-lucide="trash-2" class="w-4 h-4"></i></button>` : ''}
          </div>
        `;
      });
      lucide.createIcons();
    }

    
    function paytrackNumeric(value) {
      const cleaned = String(value ?? '').replace(/[^\u0000-\u007F]/g, '').replace(/,/g, '');
      const n = parseFloat(cleaned);
      return Number.isFinite(n) ? n : 0;
    }

    function paytrackColumnMode(col) {
      if (!col) return 'manual';
      return col.mode || (col.type === 'formula' ? 'formula' : 'manual');
    }

    function paytrackStoredColumnValue(emp, col) {
      if (!emp || !col || col.id === 'index' || col.id === 'actions') return '';
      const data = emp.customData || {};
      if (col.id === 'employee') return emp.name || '';
      if (col.id === 'attendance') {
        // A newly added employee has no attendance recorded until the user
        // explicitly chooses a status. Never default that employee to Present.
        const log = getAttendanceLogForDate(emp, activeAttendanceDate, false);
        if (log) return log.status || 'Not Recorded';
        return emp.attendanceStartsBlank ? 'Not Recorded' : 'Present';
      }
      if (Object.prototype.hasOwnProperty.call(data, col.id)) return data[col.id];
      if (['basicSalary','incentives','advance','insurance'].includes(col.id)) return 0;

      // Legacy fields are imported as manual values only.
      if (col.id === 'hours' && emp.hours != null) return emp.hours;
      if (col.id === 'rate' && emp.rate != null) return emp.rate;
      if (col.id === 'overtimeRate' && emp.overtimeRate != null) return emp.overtimeRate;
      if (col.id === 'role' && emp.role != null) return emp.role;
      return '';
    }

    function paytrackColumnValue(emp, col, stack) {
      if (!col || !emp) return '';
      if (paytrackColumnMode(col) === 'formula' && String(col.formula || '').trim()) {
        return evaluateFormula(col.formula, emp, stack);
      }
      return paytrackStoredColumnValue(emp, col);
    }

    function paytrackFindColumnByAliases(aliases) {
      const list = aliases.map(v => String(v).trim().toLowerCase());
      return (Array.isArray(columns) ? columns : []).find(col => {
        const id = String(col?.id || '').trim().toLowerCase();
        const title = String(col?.title || '').trim().toLowerCase();
        return list.includes(id) || list.includes(title);
      }) || null;
    }

    function paytrackValueForAliases(emp, aliases) {
      const col = paytrackFindColumnByAliases(aliases);
      return col ? paytrackColumnValue(emp, col, new Set()) : '';
    }

    function evaluateFormula(formulaStr, emp, stack) {
      // Explicit formulas only. There is no automatic payroll calculation.
      try {
        const resolving = stack instanceof Set ? new Set(stack) : new Set();
        const rawFormula = String(formulaStr || '').trim();
        if (!rawFormula) return 0;
        let evalStr = rawFormula;
        if (rawFormula.includes('[rate]')) applyRateFromBasic(emp);

        const replaceVariable = (token, value) => {
          const escaped = String(token).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const raw = String(value ?? '').trim();
          // Payroll formulas are arithmetic. Treat blank/non-numeric cells as 0
          // and always inject a numeric literal so JavaScript '+' cannot
          // concatenate text into an enormous payroll total.
          const normalized = raw.replace(/,/g, '').replace(/[^0-9.+-]/g, '');
          const numeric = normalized === '' ? 0 : Number(normalized);
          const replacement = Number.isFinite(numeric) ? String(numeric) : '0';
          evalStr = evalStr.replace(new RegExp('\\[' + escaped + '\\]', 'gu'), replacement);
        };

        const resolveColumn = (col) => {
          if (!col || col.id === 'index' || col.id === 'actions') return '';
          const key = String(col.id || '');
          if (resolving.has(key)) return 0;
          const next = new Set(resolving);
          next.add(key);
          return paytrackColumnValue(emp, col, next);
        };

        for (const col of (Array.isArray(columns) ? columns : [])) {
          if (!col || col.id === 'index' || col.id === 'actions') continue;
          const hasIdToken = rawFormula.includes('[' + String(col.id || '') + ']');
          const hasTitleToken = col.title && rawFormula.includes('[' + String(col.title) + ']');
          if (!hasIdToken && !hasTitleToken) continue;
          const value = resolveColumn(col);
          replaceVariable(col.id, value);
          if (col.title) replaceVariable(col.title, value);
        }

        // Compatibility aliases refer only to explicit values.
        const aliases = {
          hours: ['hours'],
          rate: ['rate', 'hourlyRate', 'سعر الساعة', 'hourly rate', 'hourlyrate', 'Hourly Rate'],
          overtimeRate: ['overtimeRate', 'overtimeHourlyRate', 'سعر ساعة الإضافي', 'Overtime Hourly Rate'],
          regularHours: ['regularHours', 'dailyRegularHours', 'Regular Hours/Day', 'regular day hours', 'ساعات اليوم'],
          overtimePay: ['overtimePay', 'حوافز'],
          meals: ['meals', 'وجبات'],
          maxAllowance: ['maxAllowance', 'مكافأة انتظام'],
          regularityBonus: ['regularityBonus', 'انتظام'],
          officialVacationPay: ['officialVacationPay', 'اجازات رسمية', 'عطلات رسمية'],
          vacationBonus: ['vacationBonus', 'مكافاة اجازات', 'مكافأة اجازات'],
          grossPay: ['grossPay'],
          tax: ['tax'],
          netPay: ['netPay']
        };
        Object.entries(aliases).forEach(([alias, ids]) => {
          // Speed: only resolve an alias column when the formula actually uses it.
          // (Resolving every alias made each formula re-evaluate the whole column chain.)
          if (!ids.some(a => rawFormula.includes('[' + a + ']'))) return;
          const col = paytrackFindColumnByAliases(ids);
          if (col) replaceVariable(alias, resolveColumn(col));
        });

        // [rate] is a legacy compatibility token even when the user has removed
        // the visible rate column. It reads the employee's regular hourly rate only
        // when the formula explicitly asks for it.
        // Employee hourly rates live in the separate rate panel, not as payroll columns.
        if (rawFormula.includes('[rate]')) replaceVariable('rate', emp?.rate ?? '');
        if (rawFormula.includes('[overtimeRate]')) replaceVariable('overtimeRate', emp?.overtimeRate ?? 0);

        if (rawFormula.includes('[overtimeHours]')) {
          let total = 0;
          forEachAttendanceLogInMonth(emp, selectedPayrollMonth, (dateStr, log) => {
            if (isOfficialVacationDate(dateStr)) return;
            total += Number(log?.overtime) || 0;
          });
          replaceVariable('overtimeHours', total);
        }
        if (rawFormula.includes('[fridayOvertimeHours]')) {
          let total = 0;
          forEachAttendanceLogInMonth(emp, selectedPayrollMonth, (dateStr, log) => {
            if (isFridayDate(dateStr) && !isOfficialVacationDate(dateStr)) total += Number(log?.overtime) || 0;
          });
          replaceVariable('fridayOvertimeHours', total);
        }
        if (rawFormula.includes('[officialVacationHours]') || rawFormula.includes('[officialVacationOvertimeHours]')) {
          let total = 0;
          forEachAttendanceLogInMonth(emp, selectedPayrollMonth, (dateStr, log) => {
            if (!isOfficialVacationDate(dateStr)) return;
            const mode = log?.officialVacationMode || ((log?.status === 'Present Official Vacation' || log?.status === 'Present') ? 'present' : '');
            if (mode === 'present') total += (Number(log?.regularHours) || 8) + (Number(log?.overtime) || 0);
          });
          replaceVariable('officialVacationHours', total);
          replaceVariable('officialVacationOvertimeHours', total);
        }

        if (rawFormula.includes('[absentDays]')) {
          let total = 0;
          forEachAttendanceLogInMonth(emp, selectedPayrollMonth, (dateStr, log) => {
            if (log?.status === 'Absent' && !isFridayDate(dateStr) && !isOfficialVacationDate(dateStr)) total++;
          });
          replaceVariable('absentDays', total);
        }

        if (rawFormula.includes('[dayOfVac]')) {
          replaceVariable('dayOfVac', vacationDaysRemaining(emp));
        }

        if (rawFormula.includes('[vacationDays]')) {
          let total = 0;
          forEachAttendanceLogInMonth(emp, selectedPayrollMonth, (dateStr, log) => {
            if (String(log?.status || '') === 'Vacation') total++;
          });
          replaceVariable('vacationDays', total);
        }

        if (rawFormula.includes('[mealDays]')) {
          let total = 0;
          forEachAttendanceLogInMonth(emp, selectedPayrollMonth, (dateStr, log) => {
            const ot = Number(log?.overtime) || 0;
            if (ot > 1) total++;
          });
          replaceVariable('mealDays', total);
        }

        if (rawFormula.includes('[officialVacationPresentDays]')) {
          let total = 0;
          forEachAttendanceLogInMonth(emp, selectedPayrollMonth, (dateStr, log) => {
            if (!isOfficialVacationDate(dateStr)) return;
            const mode = log?.officialVacationMode || ((log?.status === 'Present Official Vacation' || log?.status === 'Present') ? 'present' : '');
            if (mode === 'present') total++;
          });
          replaceVariable('officialVacationPresentDays', total);
        }

        for (const [key, val] of Object.entries(emp?.customData || {})) {
          replaceVariable(key, val);
        }

        evalStr = evalStr.replace(/\[[^\]]+\]/gu, '0');
        const result = Function(`'use strict'; return (${evalStr});`)();
        const n = Number(result);
        return Number.isFinite(n) ? n : 0;
      } catch (_) {
        return 0;
      }
    }

    const OFFICIAL_VACATION_KEY = 'paytrack_official_vacations_v1';
    let officialVacationDatesCache = null;
    function getOfficialVacationDates(){
      if (officialVacationDatesCache) return officialVacationDatesCache;
      try {
        const v = JSON.parse(localStorage.getItem(OFFICIAL_VACATION_KEY) || '[]');
        officialVacationDatesCache = Array.isArray(v) ? v.filter(Boolean) : [];
      } catch(e) { officialVacationDatesCache = []; }
      return officialVacationDatesCache;
    }
    function saveOfficialVacationDates(list){
      officialVacationDatesCache = [...new Set(list)].sort();
      localStorage.setItem(OFFICIAL_VACATION_KEY, JSON.stringify(officialVacationDatesCache));
    }
    window.addEventListener('storage', event => {
      if (event.key === OFFICIAL_VACATION_KEY) officialVacationDatesCache = null;
    });
    function isOfficialVacationDate(date){ return getOfficialVacationDates().includes(String(date)); }
    function openOfficialVacationManager(){
      const m=document.getElementById('official-vacation-modal'); if(!m)return;
      m.classList.remove('hidden'); m.classList.add('flex');
      const input=document.getElementById('official-vacation-date-input'); if(input&&!input.value)input.value=activeAttendanceDate;
      renderOfficialVacationDates();
    }
    function closeOfficialVacationManager(){
      const m=document.getElementById('official-vacation-modal'); if(!m)return;
      m.classList.add('hidden'); m.classList.remove('flex');
    }
    function addOfficialVacationDate(){
      const input=document.getElementById('official-vacation-date-input'); const date=input?.value;
      if(!date)return; const list=getOfficialVacationDates(); if(!list.includes(date))list.push(date); saveOfficialVacationDates(list);
      activeAttendanceDate=date; const picker=document.getElementById('attendance-date-picker'); if(picker)picker.value=date;
      renderOfficialVacationDates(); renderAttendanceTable(); saveAllData({silent:true});
    }
    function removeOfficialVacationDate(date){
      saveOfficialVacationDates(getOfficialVacationDates().filter(d=>d!==date)); renderOfficialVacationDates(); renderAttendanceTable();
    }
    function renderOfficialVacationDates(){
      const box=document.getElementById('official-vacation-date-list'); if(!box)return;
      const list=getOfficialVacationDates();
      box.innerHTML=list.length?list.map(d=>`<div class="flex items-center justify-between border border-slate-200 rounded-lg px-3 py-2"><span class="text-sm font-semibold text-slate-700">${d}</span><button type="button" onclick="removeOfficialVacationDate('${d}')" class="text-xs text-red-600 font-semibold">Remove</button></div>`).join(''):'<div class="text-sm text-slate-400 text-center py-4">No official vacation dates added.</div>';
    }
    function markOfficialVacation(id,dateStr,mode){
      if(!isOfficialVacationDate(dateStr)){
        alert('Add this date as an Official Vacation first.'); openOfficialVacationManager(); return;
      }
      const emp=employees.find(e=>String(e.id)===String(id)); if(!emp)return;
      if(!emp.dailyLogs)emp.dailyLogs={}; if(!emp.dailyLogs[dateStr])emp.dailyLogs[dateStr]={status:'Present',overtime:0};
      emp.dailyLogs[dateStr].status=mode==='present'?'Present Official Vacation':'Absent Official Vacation';
      emp.dailyLogs[dateStr].attendanceRecorded=true;
      emp.dailyLogs[dateStr].officialVacation=true; emp.dailyLogs[dateStr].officialVacationMode=mode;
      saveAllData({silent:true}); render();
    }
    // Hourly rate = اساسي / 30 days / 8 hours.
    function applyRateFromBasic(emp) {
      if (!emp) return 0;
      if (!emp.customData) emp.customData = {};
      const col = paytrackFindColumnByAliases(['basicSalary','اساسي','أساسي','الأساسي']);
      const basic = col ? paytrackNumeric(paytrackColumnMode(col) === 'formula' ? paytrackColumnValue(emp, col) : paytrackStoredColumnValue(emp, col)) : paytrackNumeric(emp.customData.basicSalary);
      const rate = (Number(basic) || 0) / 30 / 8;
      emp.rate = rate;
      emp.customData.rate = rate;
      return rate;
    }

    function calculateOfficialVacationPay(emp){
      applyRateFromBasic(emp);
      const rate=paytrackNumeric(paytrackValueForAliases(emp, ['rate','hourly rate','hourlyrate']));
      const month=String(selectedPayrollMonth||''); let total=0;
      forEachAttendanceLogInMonth(emp, month, (d, log) => {
        if(!isOfficialVacationDate(d))return;
        const mode=log?.officialVacationMode || (log?.status==='Present Official Vacation'?'present':log?.status==='Absent Official Vacation'?'absent':'');
        if(mode==='present') total += rate*2;
      });
      return total;
    }

    
    function calculateEmployeeMetrics(emp) {
      // These dashboard metrics read only from the values/formulas in payroll columns.
      // The total column is formula-driven; normalize to currency precision
      // before aggregating dashboard values.
      const grossPay = Math.round((paytrackNumeric(paytrackValueForAliases(emp, ['المجموع', 'مجموع', 'total'])) + Number.EPSILON) * 100) / 100;
      // The dashboard's Taxes card follows the configured tax percentage,
      // not the employee's separate insurance deduction column.
      const rate = Number(taxRate);
      const tax = Math.round((grossPay * (Number.isFinite(rate) ? rate : 0) + Number.EPSILON) * 100) / 100;
      const netPay = grossPay;
      const officialVacationPay = paytrackNumeric(paytrackValueForAliases(emp, ['عطلات رسمية', 'official vacation', 'officialVacationPay']));
      return { grossPay, tax, netPay, officialVacationPay };
    }

    let selectedEmployeeRateId = null;

    function renderEmployeeRatesPanel() {
      const selector = document.getElementById('employee-rates-selector');
      const rateInput = document.getElementById('employee-hourly-rate');
      if (!selector || !rateInput) return;

      const list = employees.filter(matchesSearch);
      if (!list.length) {
        selector.innerHTML = '<option value="">No employees</option>';
        rateInput.value = '';
        rateInput.disabled = true;
        return;
      }

      if (!list.some(e => String(e.id) === String(selectedEmployeeRateId))) {
        selectedEmployeeRateId = list[0].id;
      }

      selector.innerHTML = list.map(e =>
        `<option value="${e.id}" ${String(e.id) === String(selectedEmployeeRateId) ? 'selected' : ''}>${String(e.name || 'Employee').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</option>`
      ).join('');

      const emp = employees.find(e => String(e.id) === String(selectedEmployeeRateId));
      if (!emp) return;

      rateInput.disabled = false;
      rateInput.readOnly = true;
      rateInput.value = applyRateFromBasic(emp).toFixed(2);
    }

    function saveEmployeeRatesFromPanel() {
      // The rate is calculated from اساسي, so there is nothing to type in.
      renderEmployeeRatesPanel();
    }

    window.renderEmployeeRatesPanel = renderEmployeeRatesPanel;
    window.saveEmployeeRatesFromPanel = saveEmployeeRatesFromPanel;

    function columnReasonEscape(value) {
      return String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    }

    function columnReasonNumber(value) {
      const n = Number(value);
      return Number.isFinite(n) ? n.toLocaleString('en-US', {maximumFractionDigits: 2}) : String(value ?? '—');
    }

    function columnReasonAttendanceMetric(emp, token) {
      let total = 0;
      forEachAttendanceLogInMonth(emp, columnReasonsMonth || selectedPayrollMonth, (dateStr, log) => {
        if (token === 'overtimeHours' && !isOfficialVacationDate(dateStr)) total += Number(log?.overtime) || 0;
        else if (token === 'fridayOvertimeHours' && isFridayDate(dateStr) && !isOfficialVacationDate(dateStr)) total += Number(log?.overtime) || 0;
        else if (token === 'officialVacationHours' || token === 'officialVacationOvertimeHours') {
          if (!isOfficialVacationDate(dateStr)) return;
          const mode = log?.officialVacationMode || ((log?.status === 'Present Official Vacation' || log?.status === 'Present') ? 'present' : '');
          if (mode === 'present') total += (Number(log?.regularHours) || 8) + (Number(log?.overtime) || 0);
        } else if (token === 'absentDays' && log?.status === 'Absent' && !isFridayDate(dateStr) && !isOfficialVacationDate(dateStr)) total++;
        else if (token === 'vacationDays' && String(log?.status || '') === 'Vacation') total++;
        else if (token === 'mealDays' && (Number(log?.overtime) || 0) > 1) total++;
        else if (token === 'officialVacationPresentDays') {
          if (!isOfficialVacationDate(dateStr)) return;
          const mode = log?.officialVacationMode || ((log?.status === 'Present Official Vacation' || log?.status === 'Present') ? 'present' : '');
          if (mode === 'present') total++;
        }
      });
      return total;
    }

    let columnReasonsMonth = '';

    function columnReasonTokenValue(emp, token) {
      const aliases = {
        rate: ['rate','hourlyRate','سعر الساعة','hourly rate','hourlyrate','Hourly Rate'],
        overtimeRate: ['overtimeRate','overtimeHourlyRate','سعر ساعة الإضافي','Overtime Hourly Rate'],
        overtimeHours: ['overtimeHours'], fridayOvertimeHours: ['fridayOvertimeHours'],
        officialVacationHours: ['officialVacationHours','officialVacationOvertimeHours'],
        absentDays: ['absentDays'], vacationDays: ['vacationDays'], mealDays: ['mealDays'],
        officialVacationPresentDays: ['officialVacationPresentDays']
      };
      if (token === 'dayOfVac') return vacationDaysRemaining(emp);
      if (token === 'rate') return applyRateFromBasic(emp);
      if (token === 'overtimeRate') return Number(emp?.overtimeRate) || 0;
      if (['overtimeHours','fridayOvertimeHours','officialVacationHours','officialVacationOvertimeHours','absentDays','vacationDays','mealDays','officialVacationPresentDays'].includes(token)) return columnReasonAttendanceMetric(emp, token);
      const col = (columns || []).find(c => c && (String(c.id) === token || String(c.title || '') === token));
      if (col) return paytrackColumnValue(emp, col, new Set());
      if (aliases[token]) {
        const c = paytrackFindColumnByAliases(aliases[token]);
        if (c) return paytrackColumnValue(emp, c, new Set());
      }
      if (Object.prototype.hasOwnProperty.call(emp?.customData || {}, token)) return emp.customData[token];
      return 0;
    }

    function columnReasonFormulaDescription(col, emp) {
      const formula = String(col.formula || '').trim();
      if (!formula) return 'This column is set to formula mode but its formula is empty, so it returns 0.';
      const tokens = [...new Set([...formula.matchAll(/\[([^\]]+)\]/g)].map(m => m[1]))];
      const parts = tokens.map(token => `${token} = ${columnReasonNumber(columnReasonTokenValue(emp, token))}`);
      const id = String(col.id || '');
      const title = String(col.title || '');
      const custom = emp?.customData || {};
      let explanation = 'The displayed result is calculated using the formula saved for this column.';
      if (id === 'regularityBonus') explanation = 'Starts at 1,000. Each counted absence reduces it by 500, up to two absences; it cannot go below zero.';
      else if (id === 'meals') explanation = 'Adds 20 for each day in the selected month where recorded overtime is greater than one hour.';
      else if (id === 'overtimePay') explanation = 'Non-Friday overtime uses the employee overtime rate. Friday overtime uses twice the regular hourly rate.';
      else if (id === 'officialVacationPay') explanation = 'Pays twice the regular hourly rate for recorded hours worked on official-vacation dates marked as present.';
      else if (id === 'vacationBonus') explanation = 'Starts at 600. Each recorded vacation day reduces it by 300, up to two days; it cannot go below zero.';
      else if (id === 'absenceDeduction') explanation = 'Deducts eight regular hours at the employee regular hourly rate for each counted absence day.';
      else if (id === 'deductions') explanation = 'Adds the absence deduction, advance, and insurance values.';
      else if (id === 'total') explanation = 'Adds the earnings columns, then subtracts the total deductions.';
      else if (formula.includes('[')) explanation = 'This custom formula uses the referenced column values shown below. Change the formula in Manage Columns & Formulas to change how the result is calculated.';
      return {formula, tokens, parts, explanation};
    }

    function columnReasonsMonthChanged(value) {
      if (!value) return;
      // Formula evaluation uses the active payroll month, so keep both views aligned.
      if (value !== selectedPayrollMonth && typeof changePayrollMonth === 'function') changePayrollMonth(value);
      columnReasonsMonth = selectedPayrollMonth || value;
      renderColumnReasons();
    }

    function columnReasonSubstitutedFormula(formula, emp) {
      const raw = String(formula || '').trim();
      if (!raw) return 'No formula is configured.';
      return raw.replace(/\[([^\]]+)\]/g, (whole, token) => {
        const value = columnReasonTokenValue(emp, token);
        return columnReasonNumber(value);
      });
    }

    function renderColumnReasons() {
      const selector = document.getElementById('column-reasons-employee');
      const monthInput = document.getElementById('column-reasons-month');
      const summary = document.getElementById('column-reasons-summary');
      const head = document.getElementById('column-reasons-table-head');
      const body = document.getElementById('column-reasons-table-body');
      if (!selector || !monthInput || !summary || !head || !body) return;
      if (!columnReasonsMonth) columnReasonsMonth = selectedPayrollMonth || getCurrentMonthStr();
      if (monthInput.value !== columnReasonsMonth) monthInput.value = columnReasonsMonth;
      const oldValue = selector.value;
      selector.innerHTML = employees.map(emp => `<option value="${columnReasonEscape(emp.id)}">${columnReasonEscape(emp.name || ('Employee ' + emp.id))}</option>`).join('');
      if (employees.some(emp => String(emp.id) === String(oldValue))) selector.value = oldValue;
      const emp = employees.find(item => String(item.id) === String(selector.value)) || employees[0];
      if (!emp) {
        summary.textContent = 'No employees yet. Add an employee on the Payroll Dashboard first.';
        head.innerHTML = '';
        body.innerHTML = '<tr><td class="p-5 text-slate-500">No payroll calculations to show.</td></tr>';
        return;
      }
      summary.innerHTML = `<div class="font-bold text-base">${columnReasonEscape(emp.name || 'Unnamed employee')}</div><div class="mt-1">Calculation breakdown for <b>${columnReasonEscape(columnReasonsMonth)}</b>. The table shows formulas and substituted inputs, not standalone payroll outputs.</div>`;
      const relevantColumns = (columns || []).filter(col => col && !['index','actions','employee'].includes(col.id) && col.visible !== false);
      const rows = [
        { key: 'kind', label: 'طريقة الحساب' },
        { key: 'formula', label: 'المعادلة / Formula' },
        { key: 'substitution', label: 'المعادلة بالقيم الفعلية' },
        { key: 'inputs', label: 'القيم المستخدمة' },
        { key: 'explanation', label: 'شرح القاعدة' }
      ];
      head.innerHTML = `<tr><th class="sticky left-0 z-10 bg-slate-900 p-3 text-left min-w-44 border-r border-slate-700">تفاصيل الحساب</th>${relevantColumns.map(col => `<th class="p-3 text-center min-w-64 border-l border-slate-700 whitespace-nowrap">${columnReasonEscape(payrollArabicTitle(col) || col.title || col.id)}</th>`).join('')}</tr>`;
      body.innerHTML = rows.map(row => {
        const cells = relevantColumns.map(col => {
          const mode = paytrackColumnMode(col);
          if (mode !== 'formula') {
            const messages = {
              kind: 'Manual input',
              formula: 'لا توجد معادلة — إدخال يدوي',
              substitution: 'لا يتم استبدال قيم أو إجراء عملية حسابية.',
              inputs: 'مصدر القيمة: الإدخال اليدوي في جدول الرواتب.',
              explanation: 'تظل القيمة كما أدخلها المستخدم؛ هذا العمود لا يحسب قيمة تلقائيًا.'
            };
            return `<td class="p-3 align-top border-l border-slate-200 min-w-64"><div class="whitespace-pre-wrap break-words text-slate-700">${columnReasonEscape(messages[row.key])}</div></td>`;
          }
          const data = columnReasonFormulaDescription(col, emp);
          let content = '';
          if (row.key === 'kind') content = 'Calculated from formula';
          else if (row.key === 'formula') content = data.formula || 'No formula is configured.';
          else if (row.key === 'substitution') content = columnReasonSubstitutedFormula(data.formula, emp);
          else if (row.key === 'inputs') content = data.parts.length ? data.parts.join('\n') : 'No bracketed input variables; the formula uses constants or built-in rules.';
          else if (row.key === 'explanation') content = data.explanation;
          const isCode = row.key === 'formula' || row.key === 'substitution';
          return `<td class="p-3 align-top border-l border-slate-200 min-w-64"><div class="whitespace-pre-wrap break-words ${isCode ? 'font-mono text-xs bg-slate-50 border border-slate-200 rounded-md p-2' : 'text-slate-700'}">${columnReasonEscape(content)}</div></td>`;
        }).join('');
        return `<tr><th class="sticky left-0 z-[1] bg-slate-50 p-3 text-left font-semibold text-slate-700 border-r border-slate-200 min-w-44 align-top">${columnReasonEscape(row.label)}</th>${cells}</tr>`;
      }).join('');
    }

    function render() {
      rebuildGlobalSearchIndex();
      renderPaytrackTableSelector();
      const monthInput = document.getElementById('payroll-month-select');
      if (monthInput && monthInput.value !== selectedPayrollMonth) {
        monthInput.value = selectedPayrollMonth;
      }
      const cycleBadge = document.getElementById('active-cycle-badge');
      if (cycleBadge) {
        cycleBadge.textContent = `Active Cycle: ${selectedPayrollMonth}`;
      }

      renderPayrollTable();
      renderEmployeeRatesPanel();
      renderAttendanceTable();
      const reasonsView = document.getElementById('column-reasons-view');
      if (reasonsView && !reasonsView.classList.contains('hidden')) renderColumnReasons();
      updateStatistics();
      // Icon replacement is expensive; run it once per animation frame instead of
      // on every synchronous render call.
      if(!window.__paytrackIconFrame){
        window.__paytrackIconFrame=requestAnimationFrame(function(){
          window.__paytrackIconFrame=0;
          try{ lucide.createIcons(); }catch(_){}
        });
      }
    }

    function matchesSearch(emp) {
      if (!globalSearchQuery) return true;
      let indexed = globalSearchIndex.get(emp && emp.id);
      if (indexed === undefined) {
        const parts = [emp && emp.name, emp && emp.role, emp && emp.hours,
          ...Object.values((emp && emp.customData) || {})];
        indexed = parts.map(v => String(v == null ? '' : v).toLocaleLowerCase()).join(' ');
        globalSearchIndex.set(emp && emp.id, indexed);
      }
      return indexed.includes(globalSearchQuery);
    }

    
    function payrollArabicTitle(col) {
      const map = {
        index: 'م', employee: 'اسم الموظف', basicSalary: 'اساسي', incentives: 'حوافز',
        regularityBonus: 'انتظام', meals: 'وجبات', overtimePay: 'اضافي',
        officialVacationPay: 'اجازات رسمية', vacationBonus: 'مكافأة أجازات',
        advance: 'سلفة', insurance: 'تأمينات', absenceDeduction: 'غياب',
        deductions: 'المستقطع', total: 'المجموع', actions: 'الإجراءات'
      };
      return map[col.id] || col.title || '';
    }

    let payrollHeaderSignature = '';
    function renderPayrollTable() {
      const headerRow = document.getElementById('payroll-table-header');
      const bodyRows = document.getElementById('payroll-table-body');
      const visibleCols = columns.filter(c => c.visible && c.id !== 'actions' && c.id !== 'index');
      const headerSignature = visibleCols.map(c => `${c.id}|${c.title}|${c.align}`).join('~');
      // Searching changes only the body. Avoid rebuilding the header on each keypress.
      if (headerSignature !== payrollHeaderSignature) {
        const headerCells = ['<th class="p-2 text-center">م</th>'];
        visibleCols.forEach(col => {
          const alignClass = col.align === 'center' ? 'text-center' : 'text-start';
          headerCells.push(`<th class="p-2 ${alignClass}">${payrollArabicTitle(col)}</th>`);
        });
        headerCells.push('<th class="p-2 text-center" title="حذف الموظف">حذف</th>');
        headerRow.innerHTML = headerCells.join('');
        payrollHeaderSignature = headerSignature;
      }

      const payrollRows = document.createDocumentFragment();
      employees.filter(matchesSearch).forEach((emp, index) => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-50 transition';
        let html = `<td class="p-2 text-center font-semibold text-slate-500">${index + 1}</td>`;

        visibleCols.forEach(col => {
          const alignClass = col.align === 'center' ? 'text-center' : 'text-start';
          const mode = paytrackColumnMode(col);

          if (col.id === 'employee') {
            html += `<td class="p-2 ${alignClass} employee-cell">
              <button type="button" onclick="openEmployeeProfile(${emp.id})" class="font-bold text-slate-900 hover:text-blue-600" title="عرض سجل الموظف">${emp.name || ''}</button>
              <div class="text-xs text-slate-500">${emp.role || ''}</div>
            </td>`;
            return;
          }

          if (col.id === 'attendance') {
            const log = getAttendanceLogForDate(emp, activeAttendanceDate, true);
            const options = ['Not Recorded','Present','Vacation','Absent','Present Official Vacation','Absent Official Vacation'];
            if (isFridayDate(activeAttendanceDate)) options.push('Friday Off');
            html += `<td class="p-2 ${alignClass}"><select onchange="updateColumnValue(${emp.id}, '${col.id}', this.value)" class="px-2 py-1.5 border border-slate-300 rounded-lg text-sm font-semibold bg-white">${options.map(o => `<option value="${o}" ${log.status===o?'selected':''}>${o}</option>`).join('')}</select></td>`;
            return;
          }

          if (mode === 'formula') {
            const value = evaluateFormula(col.formula || '0', emp);
            html += `<td class="p-2 ${alignClass} font-semibold text-slate-700" title="User-defined formula">${Number.isFinite(Number(value)) ? Number(value).toFixed(2) : '0.00'}</td>`;
            return;
          }

          const value = paytrackStoredColumnValue(emp, col);
          const safe = String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
          html += `<td class="p-2 ${alignClass}"><input type="text" value="${safe}" onchange="updateColumnValue(${emp.id}, '${col.id}', this.value)" class="w-32 px-2 py-1 border border-slate-300 rounded bg-white" title="Enter the value for this column"></td>`;
        });

        html += `<td class="p-2 text-center"><button onclick="deleteEmployee(${emp.id})" aria-label="Delete ${emp.name || 'employee'}" title="Delete employee" class="text-slate-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 transition"><span aria-hidden="true" class="text-base leading-none">×</span></button></td>`;
        tr.innerHTML = html;
        payrollRows.appendChild(tr);
      });
      bodyRows.replaceChildren(payrollRows);
    }

    // Coalesce expensive full-table renders so rapid edits never trigger a render storm.
    let paytrackRenderFrame = 0;
    function schedulePaytrackRender(){
      if(paytrackRenderFrame) return;
      paytrackRenderFrame = requestAnimationFrame(function(){
        paytrackRenderFrame = 0;
        try { render(); } catch(_) {}
      });
    }

    
    function updateColumnValue(id, colId, value) {
      const emp = employees.find(e => e.id === id);
      const col = Array.isArray(columns) ? columns.find(c => c.id === colId) : null;
      if (!emp || !col) return;
      if (paytrackColumnMode(col) === 'formula') return;

      if (colId === 'employee') {
        emp.name = String(value || '').trim();
      } else if (colId === 'attendance') {
        if (!emp.dailyLogs) emp.dailyLogs = {};
        const old = getAttendanceLogForDate(emp, activeAttendanceDate, true) || {};
        const nextStatus = String(value || 'Present').trim() || 'Present';
        emp.dailyLogs[activeAttendanceDate] = {...old, status: nextStatus, regularHours: isFridayDate(activeAttendanceDate) ? 0 : (Number(old.regularHours) || 8), attendanceRecorded:true};
      } else {
        if (!emp.customData) emp.customData = {};
        emp.customData[colId] = value;
        // Legacy mirrors only. These do not drive payroll calculations.
        if (colId === 'hours') emp.hours = value;
        if (colId === 'rate') emp.rate = value;
        if (colId === 'overtimeRate') emp.overtimeRate = value;
      }

      try { saveAllData({silent:true}); } catch (_) {}
      try { syncActivePaytrackTable(); } catch (_) {}
      schedulePaytrackRender();
    }

    window.updateColumnValue = updateColumnValue;

    function updateEmpField(id, field, value) {
      const emp = employees.find(e => e.id === id);
      if (emp) {
        emp[field] = parseFloat(value) || 0;
        try { if(typeof saveAllData === 'function') saveAllData({silent:true}); } catch(_) {}
        schedulePaytrackRender();
      }
    }

    function updateCustomField(id, colId, value) {
      const emp = employees.find(e => e.id === id);
      if (emp) {
        if (!emp.customData) emp.customData = {};
        emp.customData[colId] = value;
        try { if(typeof saveAllData === 'function') saveAllData({silent:true}); } catch(_) {}
        schedulePaytrackRender();
      }
    }

    function changeActiveAttendanceDate(dateStr) {
      if (!dateStr) return;
      activeAttendanceDate = dateStr;
      document.getElementById('active-date-badge').textContent = `Date: ${dateStr}`;
      renderAttendanceTable();
    }

    function renderAttendanceTable() {
      const datePicker = document.getElementById('attendance-date-picker');
      if (datePicker.value !== activeAttendanceDate) {
        datePicker.value = activeAttendanceDate;
      }
      document.getElementById('active-date-badge').textContent = `Date: ${activeAttendanceDate}`;

      const body = document.getElementById('attendance-table-body');
      const officialHoliday = isOfficialVacationDate(activeAttendanceDate);
      const notice = document.getElementById('official-vacation-notice');
      const noticeTitle = document.getElementById('official-vacation-notice-title');
      if (notice) {
        notice.classList.toggle('hidden', !officialHoliday);
        if (officialHoliday && noticeTitle) {
          noticeTitle.textContent = activeAttendanceDate === getTodayDateStr()
            ? 'Official Vacation Today'
            : `Official Vacation — ${activeAttendanceDate}`;
        }
      }

      const filteredEmps = employees.filter(matchesAttendanceSearch);
      const attendanceRows = [];

      filteredEmps.forEach((emp, index) => {
        const log = getAttendanceLogForDate(emp, activeAttendanceDate, true);
        const isFriday = isFridayDate(activeAttendanceDate);
        const officialHolidayForDate = isOfficialVacationDate(activeAttendanceDate);
        if (isFriday && !officialHolidayForDate && log.status === 'Present' && !(Number(log.overtime) > 0)) {
          log.status = 'Friday Off';
          log.regularHours = 0;
        }

        attendanceRows.push(`
          <tr class="hover:bg-slate-50 transition">
            <td class="p-4 text-center font-semibold text-slate-500">${index + 1}</td>
            <td class="p-4">
              <div class="font-bold text-slate-900">${emp.name}</div>
              <div class="text-xs text-slate-500">${emp.role}</div>
            </td>
            <td class="p-4">
              <select onchange="updateDailyStatus(${emp.id}, '${activeAttendanceDate}', this.value)" class="px-3 py-1.5 border border-slate-300 rounded-lg text-sm font-semibold bg-white focus:outline-none">
                ${officialHolidayForDate ? `
                  <option value="Not Recorded" ${log.status === 'Not Recorded' ? 'selected' : ''}>⚪ Not Recorded</option>
                  <option value="Present Official Vacation" ${(log.status === 'Present Official Vacation' || log.status === 'Present') ? 'selected' : ''}>🟢 Present Official Vacation (2×)</option>
                  <option value="Absent Official Vacation" ${(log.status === 'Absent Official Vacation' || log.status === 'Absent') ? 'selected' : ''}>🔴 Absent Official Vacation (No Deduction)</option>
                ` : `
                  <option value="Not Recorded" ${log.status === 'Not Recorded' ? 'selected' : ''}>⚪ Not Recorded</option>
                  <option value="Present" ${log.status === 'Present' ? 'selected' : ''}>🟢 Present</option>
                  <option value="Vacation" ${log.status === 'Vacation' ? 'selected' : ''}>🔵 Vacation</option>
                  <option value="Absent" ${log.status === 'Absent' ? 'selected' : ''}>🔴 Absent</option>
                  ${isFriday ? `<option value="Friday Off" ${log.status === 'Friday Off' ? 'selected' : ''}>⚪ Friday Off</option>` : ''}
                `}
              </select>
            </td>
            <td class="p-4">
              <div class="flex items-center gap-2">
                <input type="number" min="0" step="0.5" value="${log.overtime || 0}" onchange="updateDailyOvertime(${emp.id}, '${activeAttendanceDate}', this.value)" class="w-24 px-3 py-1.5 border border-slate-300 rounded-lg font-bold text-sm text-center">
                <span class="text-xs text-slate-500 font-medium">hrs</span>
              </div>
            </td>
            <td class="p-4">
              ${(() => { const left = vacationDaysRemaining(emp); return `<div class="flex items-center gap-2 whitespace-nowrap">
                <span class="inline-flex min-w-[2.5rem] justify-center rounded-full px-2.5 py-1 text-sm font-bold ${left < 0 ? 'bg-rose-100 text-rose-700' : (left <= 3 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}" title="Days of vacation left">${left}</span>
                <span class="text-xs text-slate-500">of</span>
                <input type="number" step="1" value="${vacationAllowanceOf(emp)}" onchange="setVacationAllowance(${emp.id}, this.value)" title="Yearly vacation allowance" class="w-16 px-2 py-1 border border-slate-300 rounded-lg text-xs font-semibold text-center">
              </div>`; })()}
            </td>
            <td class="p-4 action-buttons">
              <div class="official-vacation-actions">
                ${officialHolidayForDate ? `
                  <button type="button" class="official-vacation-btn official-vacation-present" onclick="markOfficialVacation(${emp.id}, '${activeAttendanceDate}', 'present')">Present (2× Rate)</button>
                  <button type="button" class="official-vacation-btn official-vacation-absent" onclick="markOfficialVacation(${emp.id}, '${activeAttendanceDate}', 'absent')">Absent (No Deduction)</button>
                ` : ''}
                <button type="button" class="text-xs text-blue-600 font-semibold hover:underline" onclick="openYearAttendanceModal(${emp.id})">View Year</button>
              </div>
            </td>
          </tr>
        `);
      });
      body.innerHTML = attendanceRows.join('');
    }

    // ---- Bill Calculator (from BILL_calculator.xlsx) ----
    const BILL_KEY = 'paytrack_bill_calculator_v1';
    // label = المقاس, area = SIZE in m². These are the sizes from the spreadsheet; sizes can be added/removed.
    const BILL_DEFAULT_SIZES = [
      { id: 'd0', label: '160*220', area: 2.2 * 1.6 },
      { id: 'd1', label: '200*280', area: 2 * 2.8 },
      { id: 'd2', label: '240*325', area: 2.4 * 3.25 },
      { id: 'd3', label: '20*60',   area: 20 * 0.6 },
      { id: 'd4', label: '20*80',   area: 20 * 0.8 },
      { id: 'd5', label: '20*100',  area: 20 * 1 },
      { id: 'd6', label: '20*120',  area: 20 * 1.2 },
      { id: 'd7', label: '20*150',  area: 20 * 1.5 }
    ].map(x => ({ id: x.id, label: x.label, area: Math.round(x.area * 10000) / 10000 }));
    function billLoad() {
      let v = {};
      try { v = JSON.parse(localStorage.getItem(BILL_KEY) || '{}') || {}; } catch (_) {}
      const sizes = Array.isArray(v.sizes) ? v.sizes.filter(x => x && x.id && Number(x.area) > 0)
                                           : BILL_DEFAULT_SIZES.map(x => ({ ...x }));
      let counts = {};
      if (Array.isArray(v.counts)) v.counts.forEach((c, i) => { if (c !== '' && c != null) counts['d' + i] = c; });   // older saved format
      else if (v.counts && typeof v.counts === 'object') counts = v.counts;
      return { sizes, counts, price: v.price ?? '', bills: Array.isArray(v.bills) ? v.bills : [], models: Array.isArray(v.models) ? v.models.filter(m => m && m.name) : [] };
    }
    function billSave(st) { try { localStorage.setItem(BILL_KEY, JSON.stringify(st)); } catch (_) {} }
    const billFmt = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const billEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

    function billTotals() {
      const st = billLoad();
      let m2 = 0;
      st.sizes.forEach(sz => { m2 += Number(sz.area) * (Number(st.counts[sz.id]) || 0); });
      return { st, m2, price: m2 * (Number(st.price) || 0) };
    }

    function renderBill() {
      try { billFontInit(); } catch (_) {}
      const body = document.getElementById('bill-table-body');
      if (!body) return;
      const st = billLoad();
      body.innerHTML = st.sizes.length ? st.sizes.map((sz, i) =>
        '<tr><td class="px-4 py-2 text-lg font-bold text-slate-800 whitespace-nowrap" dir="ltr"><span class="inline-flex items-center gap-2">' +
        [[-1, '▲', 'Move up', i === 0], [1, '▼', 'Move down', i === st.sizes.length - 1]].map(([step, icon, name, off]) => '<button type="button" data-id="' + billEsc(sz.id) + '" onclick="billMoveSize(this.dataset.id,' + step + ')" title="' + name + '" aria-label="' + name + '"' + (off ? ' disabled' : '') + ' class="w-7 h-7 rounded-md border border-slate-300 bg-white text-slate-700 text-xs hover:bg-slate-100 disabled:opacity-30">' + icon + '</button>').join('') +
        '<span>' + billEsc(sz.label) + '</span></span></td>' +
        '<td class="px-4 py-2 text-lg text-slate-600">' + billFmt(sz.area) + '</td>' +
        '<td class="px-4 py-1.5"><input type="number" min="0" step="any" inputmode="decimal" data-id="' + billEsc(sz.id) + '" value="' + billEsc(st.counts[sz.id] ?? '') + '" oninput="billCountChanged(this.dataset.id,this.value)" class="w-36 px-3 py-2.5 border-2 border-slate-300 rounded-xl text-2xl font-bold text-center" placeholder="0"></td>' +
        '<td class="px-4 py-2 text-lg font-bold text-slate-900" data-row="' + billEsc(sz.id) + '">0.00</td>' +
        '<td class="px-4 py-2"><button type="button" class="text-rose-600 text-sm font-bold hover:underline" onclick="billRemoveSize(this.dataset.id)" data-id="' + billEsc(sz.id) + '">Remove</button></td></tr>'
      ).join('') : '<tr><td colspan="5" class="px-4 py-6 text-center text-slate-500">No sizes. Add one below or restore the defaults.</td></tr>';
      const price = document.getElementById('bill-price');
      if (price && document.activeElement !== price) price.value = st.price ?? '';
      const dl = document.getElementById('bill-models-list');
      if (dl) dl.innerHTML = st.models.map(m => '<option value="' + billEsc(m.name) + '">' + billEsc(m.price) + '</option>').join('');
      billRefresh();
    }

    function billRefresh() {
      const { st, m2, price } = billTotals();
      st.sizes.forEach(sz => {
        const el = document.querySelector('#bill-table-body [data-row="' + sz.id + '"]');
        if (el) el.textContent = billFmt(Number(sz.area) * (Number(st.counts[sz.id]) || 0));
      });
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      set('bill-total-m2', billFmt(m2));
      set('bill-total-price', billFmt(price));
      const list = document.getElementById('bill-list');
      if (list) {
        list.innerHTML = st.bills.length
          ? st.bills.map((b, i) => '<li class="flex items-center justify-between py-2"><span class="text-slate-500 text-xs">' + (i + 1) + '. ' + String(b.at || '') + '</span><span class="flex items-center gap-3"><span class="font-semibold">' + billFmt(b.amount) + '</span>' + ((b.lines && b.lines.length) ? '<button type="button" class="text-blue-600 text-xs font-bold hover:underline" onclick="billPrintSaved(' + i + ')">Print</button><button type="button" class="text-blue-600 text-xs font-bold hover:underline" title="Receipt with calculations" onclick="billPrintSaved(' + i + ',true)">+calc</button>' : '') + '<button type="button" class="text-rose-600 text-xs font-bold hover:underline" onclick="billRemove(' + i + ')">Remove</button></span></li>').join('')
          : '<li class="py-2 text-slate-500 text-xs">No bills added yet.</li>';
      }
      set('bill-total-bills', billFmt(st.bills.reduce((a, b) => a + (Number(b.amount) || 0), 0)));
    }

    function billCountChanged(id, v) { const st = billLoad(); st.counts[id] = v; billSave(st); billRefresh(); }
    function billFindModel(st, name) { const k = String(name || '').trim().toLowerCase(); return k ? st.models.find(m => String(m.name).trim().toLowerCase() === k) : null; }
    function billModelPriceForGrade(m, grade) {
      if (!m) return 0;
      const g = String(grade || 'A').trim().toUpperCase();
      // Older saved models had one price; keep them working as both grades until edited.
      const legacy = Number(m.price) || 0;
      return g === 'B' ? (Number(m.priceB ?? legacy) || 0) : (Number(m.priceA ?? legacy) || 0);
    }
    function billGradeChanged(v) {
      const modelName = document.getElementById('bill-model')?.value || '';
      const st = billLoad(); const m = billFindModel(st, modelName);
      if (m) { st.price = billModelPriceForGrade(m, v); billSave(st); const pi = document.getElementById('bill-price'); if (pi) pi.value = st.price; billRefresh(); }
    }
    function billPriceChanged(v) {
      const st = billLoad(); const raw = String(v ?? '').trim();
      if (raw !== '' && isNaN(Number(raw))) {                 // a model name was typed in the price box
        const m = billFindModel(st, raw);
        if (m) {
          const grade = document.getElementById('bill-grade')?.value || 'A';
          st.price = billModelPriceForGrade(m, grade); billSave(st);
          const pi = document.getElementById('bill-price'); if (pi) pi.value = st.price;
          const mi = document.getElementById('bill-model'); if (mi) mi.value = m.name;
          billRefresh();
        }
        return;
      }
      st.price = raw; billSave(st); billRefresh();
    }
    function billModelTyped(v) {
      const st = billLoad(); const m = billFindModel(st, v);
      if (m) { const grade = document.getElementById('bill-grade')?.value || 'A'; st.price = billModelPriceForGrade(m, grade); billSave(st); const pi = document.getElementById('bill-price'); if (pi) pi.value = st.price; billRefresh(); }
    }
    function billSubTab(t) {
      const calc = document.getElementById('bill-calc-view'), mod = document.getElementById('bill-models-view');
      if (calc) calc.classList.toggle('hidden', t !== 'calc'); if (mod) mod.classList.toggle('hidden', t !== 'models');
      const on = 'px-4 py-2 rounded-lg text-sm font-bold bg-blue-600 text-white', off = 'px-4 py-2 rounded-lg text-sm font-bold bg-white text-slate-700 border border-slate-300';
      const a = document.getElementById('bill-tab-calc'), b = document.getElementById('bill-tab-models');
      if (a) a.className = t === 'calc' ? on : off; if (b) b.className = t === 'models' ? on : off;
      if (t === 'models') renderBillModels();
    }
    function renderBillModels() {
      const st = billLoad();
      const body = document.getElementById('bill-models-body');
      if (body) body.innerHTML = st.models.length ? st.models.map((m, i) => {
        const legacy = Number(m.price) || 0;
        const priceA = Number(m.priceA ?? legacy) || 0;
        const priceB = Number(m.priceB ?? legacy) || 0;
        return '<tr><td class="px-4 py-2 text-base font-bold text-slate-800">' + billEsc(m.name) + '</td>' +
          '<td class="px-4 py-2"><input type="number" min="0" step="0.01" value="' + billEsc(priceA) + '" onchange="billModelPrice(' + i + ',&#39;A&#39;,this.value)" class="w-32 px-3 py-1.5 border border-slate-300 rounded-lg text-base font-semibold"></td>' +
          '<td class="px-4 py-2"><input type="number" min="0" step="0.01" value="' + billEsc(priceB) + '" onchange="billModelPrice(' + i + ',&#39;B&#39;,this.value)" class="w-32 px-3 py-1.5 border border-slate-300 rounded-lg text-base font-semibold"></td>' +
          '<td class="px-4 py-2"><input type="number" min="0" step="0.001" value="' + billEsc(m.weight ?? '') + '" onchange="billModelWeight(' + i + ',this.value)" class="w-32 px-3 py-1.5 border border-slate-300 rounded-lg text-base font-semibold" placeholder="0"></td>' +
          '<td class="px-4 py-2"><button type="button" class="text-rose-600 text-sm font-bold hover:underline" onclick="billModelRemove(' + i + ')">Remove</button></td></tr>';
      }).join('') : '<tr><td colspan="5" class="px-4 py-6 text-center text-slate-500">No models yet. Add one above.</td></tr>';
      const dl = document.getElementById('bill-models-list');
      if (dl) dl.innerHTML = st.models.map(m => '<option value="' + billEsc(m.name) + '"></option>').join('');
    }
    function billModelAdd() {
      const n = (document.getElementById('bill-model-new-name').value || '').trim();
      const prA = Number(document.getElementById('bill-model-new-price-a').value);
      const prB = Number(document.getElementById('bill-model-new-price-b').value);
      if (!n || !(prA > 0) || !(prB > 0)) { showToast('Enter the model name and both Grade A and Grade B prices per m².', 'error'); return; }
      const wt = Number(document.getElementById('bill-model-new-weight').value);
      const st = billLoad(); const ex = billFindModel(st, n);
      if (ex) { ex.priceA = prA; ex.priceB = prB; delete ex.price; if (wt > 0) ex.weight = wt; }
      else st.models.push({ name: n, priceA: prA, priceB: prB, ...(wt > 0 ? { weight: wt } : {}) });
      billSave(st);
      document.getElementById('bill-model-new-name').value = '';
      document.getElementById('bill-model-new-price-a').value = '';
      document.getElementById('bill-model-new-price-b').value = '';
      document.getElementById('bill-model-new-weight').value = '';
      renderBillModels();
    }
    function billModelPrice(i, grade, v) {
      const st = billLoad(); const value = Number(v);
      if (st.models[i] && Number.isFinite(value) && value >= 0) {
        const m = st.models[i];
        if (m.priceA == null) m.priceA = Number(m.price) || 0;
        if (m.priceB == null) m.priceB = Number(m.price) || 0;
        if (String(grade).toUpperCase() === 'B') m.priceB = value; else m.priceA = value;
        delete m.price;
        billSave(st);
        const selected = billFindModel(st, document.getElementById('bill-model')?.value || '');
        if (selected === m) billGradeChanged(document.getElementById('bill-grade')?.value || 'A');
      }
      renderBillModels();
    }
    function billModelWeight(i, v) {
      const st = billLoad(); const value = Number(v);
      if (st.models[i] && Number.isFinite(value) && value >= 0) {
        if (String(v).trim() === '') delete st.models[i].weight; else st.models[i].weight = value;
        billSave(st);
      }
      renderBillModels();
    }
    function billModelRemove(i) { const st = billLoad(); st.models.splice(i, 1); billSave(st); renderBillModels(); }
    function billResetCounts() { const st = billLoad(); st.counts = {}; billSave(st); renderBill(); }

    function billMoveSize(id, step) {
      const st = billLoad();
      const i = st.sizes.findIndex(sz => sz.id === id), j = i + step;
      if (i < 0 || j < 0 || j >= st.sizes.length) return;
      [st.sizes[i], st.sizes[j]] = [st.sizes[j], st.sizes[i]];
      billSave(st); renderBill();
    }
    function billAddSize() {
      const w = Number(document.getElementById('bill-new-w').value);
      const h = Number(document.getElementById('bill-new-h').value);
      if (!(w > 0) || !(h > 0)) { showToast('Enter the width and length in meters.', 'error'); return; }
      const round2 = n => Math.round(n * 100) / 100;
      const label = document.getElementById('bill-new-label').value.trim() || (round2(w * 100) + '*' + round2(h * 100));
      const st = billLoad();
      st.sizes.push({ id: 'n' + Date.now().toString(36), label, area: Math.round(w * h * 10000) / 10000 });
      billSave(st);
      ['bill-new-label', 'bill-new-w', 'bill-new-h'].forEach(id => { document.getElementById(id).value = ''; });
      renderBill();
      showToast('Size ' + label + ' added.', 'success');
    }
    function billRemoveSize(id) {
      const st = billLoad();
      st.sizes = st.sizes.filter(sz => sz.id !== id);
      delete st.counts[id];
      billSave(st); renderBill();
    }
    function billRestoreSizes() {
      const st = billLoad();
      const have = new Set(st.sizes.map(sz => sz.id));
      BILL_DEFAULT_SIZES.forEach(d => { if (!have.has(d.id)) st.sizes.push({ ...d }); });
      // keep the original order: defaults first, then custom sizes
      st.sizes.sort((a, b) => {
        const ia = BILL_DEFAULT_SIZES.findIndex(d => d.id === a.id), ib = BILL_DEFAULT_SIZES.findIndex(d => d.id === b.id);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
      billSave(st); renderBill();
    }

    function billLinesFromState(st) {
      return st.sizes.filter(sz => Number(st.counts[sz.id]) > 0).map(sz => ({ label: sz.label, count: Number(st.counts[sz.id]), area: Number(sz.area) }));
    }
    var __lastBillCustomer = '';   // name used by the last saved bill (the field is cleared on save)
    function billPushCurrent(st, price) {
      const now = new Date();
      const field = id => (document.getElementById(id)?.value || '').trim();
      if (field('bill-customer')) __lastBillCustomer = field('bill-customer');
      st.bills.push({
        amount: Math.round(price * 100) / 100,
        at: now.toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }),
        date: now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0'),
        customer: field('bill-customer'), model: field('bill-model'), grade: field('bill-grade') || 'A', pricePerMeter: Number(st.price) || 0,
        lines: billLinesFromState(st)
      });
      st.counts = {};
      const c = document.getElementById('bill-customer'); if (c) c.value = '';
      const mo = document.getElementById('bill-model'); if (mo) mo.value = '';
    }
    function billSaveCurrent() {
      const { st, price } = billTotals();
      if (!(price > 0)) { showToast('Enter counts and a price per meter first.', 'error'); return; }
      billPushCurrent(st, price);
      billSave(st); renderBill();
      showToast('Bill added to TOTAL BILLS.', 'success');
    }
    // Finish = this car is done: save its bill (if it has an amount), add 1 to "Num cars in week", clear the counts.
    function billFinish() {
      const { st, price } = billTotals();
      let customer = (document.getElementById('bill-customer')?.value || '').trim();
      if (price > 0) billPushCurrent(st, price); else st.counts = {};
      // The name field is emptied when a bill is saved/printed first, so reuse that bill's client for this car.
      if (!customer) customer = __lastBillCustomer;
      __lastBillCustomer = '';
      billSave(st);
      const n = carsWeekAdd(1, customer);
      renderBill();
      showToast('Finished. Cars this week: ' + n, 'success');
    }


    // ================= Share as PDF (straight to WhatsApp / any app via the phone's share sheet) =================
    // Each "Share" button sets a short-lived flag, then runs the normal print builder. At the point where the
    // builder would open the print dialog, outputDoc() builds a real PDF from the same page and shares the file.
    var __shareAt = 0;
    function shareMode(fn) { __shareAt = Date.now(); try { fn(); } catch (e) { __shareAt = 0; throw e; } }
    function outputDoc(win, onDone) {
      if (__shareAt && Date.now() - __shareAt < 20000) { __shareAt = 0; sharePdfFromWindow(win, onDone); return; }
      win.focus(); win.print();
    }
    function sharePdfToast(msg, ms) {
      let t = document.getElementById('sharePdfToast');
      if (!t) { t = document.createElement('div'); t.id = 'sharePdfToast'; t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#0f172a;color:#fff;padding:10px 18px;border-radius:12px;font:600 13px Arial,sans-serif;z-index:99999;box-shadow:0 6px 24px rgba(0,0,0,.3)'; document.body.appendChild(t); }
      t.textContent = msg; t.style.display = 'block';
      clearTimeout(t._h); if (ms) t._h = setTimeout(() => { t.style.display = 'none'; }, ms);
    }
    function pdfPageInfo(doc) {
      const css = Array.from(doc.querySelectorAll('style')).map(x => x.textContent).join(' ');
      const m = /@page\s*\{([^}]*)\}/.exec(css) || [];
      const body = m[1] || '';
      const landscape = /landscape/i.test(body);
      const mm = /margin\s*:\s*([\d.]+)mm/i.exec(body);
      return { landscape, margin: mm ? parseFloat(mm[1]) : 8 };
    }
    async function buildPdfBlob(win) {
      const doc = win.document;
      const info = pdfPageInfo(doc);
      const pageW = info.landscape ? 297 : 210, pageH = info.landscape ? 210 : 297, m = info.margin;
      const pxPerMm = 96 / 25.4;
      const contentW = Math.round((pageW - 2 * m) * pxPerMm);
      const frame = win.frameElement;
      if (frame) { frame.style.width = contentW + 'px'; frame.style.height = '1200px'; }
      doc.body.style.margin = '0'; doc.body.style.padding = '0'; doc.body.style.width = contentW + 'px';
      try { await Promise.race([doc.fonts ? doc.fonts.ready : null, new Promise(r => setTimeout(r, 2500))]); } catch (_) {}
      await new Promise(r => setTimeout(r, 150));
      await window.ptLoadPdfLibs();
      if (!window.html2canvas || !(window.jspdf && window.jspdf.jsPDF)) throw new Error('PDF library not loaded (internet needed the first time).');
      // cut points: never in the middle of a table row / block; honour explicit page breaks
      const top0 = doc.body.getBoundingClientRect().top + (win.scrollY || 0);
      const rel = el => { const r = el.getBoundingClientRect(); return { t: (r.top - doc.body.getBoundingClientRect().top), b: (r.bottom - doc.body.getBoundingClientRect().top) }; };
      const safe = new Set(), forced = new Set();
      Array.from(doc.body.children).forEach((el, i) => {
        const r = rel(el), cs = win.getComputedStyle(el);
        if (i > 0 && /always|page/.test(cs.breakBefore || cs.pageBreakBefore || '')) forced.add(Math.round(r.t));
        if (/always|page/.test(cs.breakAfter || cs.pageBreakAfter || '')) forced.add(Math.round(r.b));
        safe.add(Math.round(r.b));
      });
      doc.querySelectorAll('tr').forEach(tr => safe.add(Math.round(rel(tr).b)));
      const totalH = Math.ceil(Math.max(doc.body.scrollHeight, doc.body.getBoundingClientRect().height));
      const pageHpx = Math.floor((pageH - 2 * m) * pxPerMm);
      const safeArr = Array.from(safe).sort((a, b) => a - b), forcedArr = Array.from(forced).sort((a, b) => a - b);
      const cuts = [0]; let guard = 0;
      while (cuts[cuts.length - 1] < totalH - 2 && guard++ < 200) {
        const start = cuts[cuts.length - 1], limit = start + pageHpx;
        let next = null;
        const f = forcedArr.find(y => y > start + 2 && y <= limit);
        if (f != null) next = f;
        else if (limit >= totalH) next = totalH;
        else { for (let i = safeArr.length - 1; i >= 0; i--) { if (safeArr[i] <= limit && safeArr[i] > start + pageHpx * 0.3) { next = safeArr[i]; break; } } if (next == null) next = limit; }
        cuts.push(next);
      }
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: info.landscape ? 'landscape' : 'portrait', compress: true });
      // High resolution (3x) and lossless PNG so text and lines look like the printed page.
      const scale = 3;
      const h2c = (extra) => window.html2canvas(doc.body, Object.assign({ scale, backgroundColor: '#ffffff', useCORS: true, windowWidth: contentW, width: contentW, scrollX: 0, scrollY: 0, logging: false }, extra || {}));
      const single = (totalH * scale <= 14000) && (contentW * scale * totalH * scale <= 90e6);
      const full = single ? await h2c() : null;
      for (let i = 0; i + 1 < cuts.length; i++) {
        const hCss = cuts[i + 1] - cuts[i]; if (hCss <= 1) continue;
        let part;
        if (single) {
          const y0 = Math.round(cuts[i] * scale), y1 = Math.min(full.height, Math.round(cuts[i + 1] * scale));
          const h = y1 - y0; if (h <= 2) continue;
          part = document.createElement('canvas'); part.width = full.width; part.height = h;
          const ctx = part.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, part.width, h);
          ctx.drawImage(full, 0, y0, full.width, h, 0, 0, full.width, h);
        } else {
          part = await h2c({ x: 0, y: cuts[i], height: hCss });
        }
        if (i > 0) pdf.addPage('a4', info.landscape ? 'landscape' : 'portrait');
        pdf.addImage(part.toDataURL('image/png'), 'PNG', m, m, pageW - 2 * m, (part.height / scale) / pxPerMm, undefined, 'FAST');
        part.width = part.height = 0;
      }
      return pdf.output('blob');
    }
    function pdfFileName(win) {
      const t = (win.document.title || 'PayTrack').replace(/[\\/:*?"<>|]+/g, ' ').trim().replace(/\s+/g, '_');
      return (t || 'PayTrack') + '_' + new Date().toISOString().slice(0, 10) + '.pdf';
    }
    function downloadBlob(blob, name) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    }
    function showSendPdfDialog(file, title) {
      const ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px';
      ov.innerHTML = '<div style="background:#fff;border-radius:16px;padding:20px;max-width:360px;width:100%;font-family:Arial,sans-serif;text-align:center"><div style="font-weight:800;font-size:16px;margin-bottom:6px">PDF ready</div><div style="font-size:13px;color:#475569;margin-bottom:14px">Tap the button, then choose WhatsApp.</div><button id="spSend" style="width:100%;background:#16a34a;color:#fff;border:0;border-radius:10px;padding:12px;font-weight:700;font-size:14px;margin-bottom:8px">Send via WhatsApp / Share</button><button id="spSave" style="width:100%;background:#e2e8f0;border:0;border-radius:10px;padding:10px;font-weight:600;font-size:13px;margin-bottom:8px">Save PDF to device</button><button id="spClose" style="background:none;border:0;color:#64748b;font-size:13px">Close</button></div>';
      document.body.appendChild(ov);
      ov.querySelector('#spClose').onclick = () => ov.remove();
      ov.querySelector('#spSave').onclick = () => downloadBlob(file, file.name);
      ov.querySelector('#spSend').onclick = async () => {
        try { await navigator.share({ files: [file], title }); ov.remove(); }
        catch (e) { if (e && e.name !== 'AbortError') { downloadBlob(file, file.name); sharePdfToast('Sharing is not available here — PDF saved; attach it in WhatsApp.', 6000); } }
      };
    }
    async function sharePdfFromWindow(win, onDone) {
      const frame = win.frameElement;
      const cleanup = () => { try { if (frame && frame.parentNode) frame.parentNode.removeChild(frame); } catch (_) {} if (onDone) onDone(); };
      try {
        sharePdfToast('Preparing PDF…');
        const blob = await buildPdfBlob(win);
        const name = pdfFileName(win), title = win.document.title || 'PayTrack';
        const file = new File([blob], name, { type: 'application/pdf' });
        cleanup();
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title }); sharePdfToast('Shared ✓', 2000); }
          catch (e) {
            if (e && e.name === 'AbortError') { sharePdfToast('Cancelled', 1500); }
            else { sharePdfToast('', 1); showSendPdfDialog(file, title); }   // share needs a fresh tap after the long render
          }
        } else {
          // browser cannot share files (e.g. desktop): save the PDF and open WhatsApp Web so it can be attached
          downloadBlob(file, name);
          sharePdfToast('PDF saved — attach it in WhatsApp', 6000);
        }
      } catch (err) {
        console.error(err); cleanup();
        sharePdfToast('', 1);
        alert('Could not create the PDF: ' + (err && err.message ? err.message : err) + '\nYou can still use the Print button and choose Save as PDF.');
      }
    }

    // ---- Printable invoice (فاتورة): العدد | فئة | الصنف, with an الاجمالي row ----
    function billShareCurrent(withCalc) { shareMode(() => billPrintCurrent(!!withCalc)); }
    function billShareAll() { shareMode(() => billPrintAll()); }

    function billPrintCurrent(withCalc) {
      const { st, price } = billTotals();
      const lines = billLinesFromState(st);
      if (!lines.length) { showToast('Enter the counts first.', 'error'); return; }
      const now = new Date();
      billPrintInvoice({
        date: now, customer: (document.getElementById('bill-customer')?.value || '').trim(), model: (document.getElementById('bill-model')?.value || '').trim(),
        grade: (document.getElementById('bill-grade')?.value || '').trim() || 'A', lines, total: price,
        calc: !!withCalc, pricePerMeter: Number(st.price) || 0, title: withCalc ? 'اذن تسليم' : 'فاتورة'
      });
    }
    function billInvFromSaved(b, withCalc) {
      const [y, m, d] = String(b.date || '').split('-').map(Number);
      const sizes = billLoad().sizes;
      const lines = (b.lines || []).map(l => {
        if (Number(l.area) > 0) return l;
        const sz = sizes.find(x => x.label === l.label);   // older bills: look the area up by size label
        return { ...l, area: sz ? Number(sz.area) : 0 };
      });
      const m2 = lines.reduce((a, l) => a + (Number(l.area) || 0) * (Number(l.count) || 0), 0);
      const ppm = Number(b.pricePerMeter) || (m2 > 0 ? (Number(b.amount) || 0) / m2 : 0);
      return { date: y ? new Date(y, m - 1, d) : new Date(), customer: b.customer || '', model: b.model || '', grade: b.grade || 'A', lines, total: Number(b.amount) || 0,
        calc: !!withCalc, pricePerMeter: ppm, title: withCalc ? 'اذن تسليم' : 'فاتورة' };
    }
    function billPrintSaved(i, withCalc) {
      const b = billLoad().bills[i];
      if (!b || !b.lines || !b.lines.length) { showToast('This bill has no saved items.', 'error'); return; }
      billPrintInvoice(billInvFromSaved(b, withCalc));
    }
    // Prints every saved bill as its own receipt (with calculations); the last receipt also shows the addition of all the receipt totals.
    function billPrintAll() {
      const bills = billLoad().bills;
      const usable = bills.filter(b => b && b.lines && b.lines.length);
      if (!usable.length) { showToast('No saved bills with items to print yet.', 'error'); return; }
      const pages = usable.map(b => billInvFromSaved(b, true));
      pages[pages.length - 1].grandTotals = pages.map(p => p.total);
      if (usable.length < bills.length) showToast((bills.length - usable.length) + ' older bill(s) without saved items were skipped.', 'error');
      billPrintInvoice({ pages });
    }

    // Receipt / invoice print font (chosen in the Bill Calculator, remembered in this browser).
    const BILL_FONT_KEY = 'paytrack_bill_font';
    const BILL_FONTS = [
      ['', 'Default (Cairo / Tahoma)'], ['Tahoma', 'Tahoma'], ['Arial', 'Arial'], ['Segoe UI', 'Segoe UI'],
      ['Traditional Arabic', 'Traditional Arabic (خط عربي تقليدي)'], ['Simplified Arabic', 'Simplified Arabic'],
      ['Times New Roman', 'Times New Roman'], ['Calibri', 'Calibri'], ['Courier New', 'Courier New'],
      ['Cairo', 'Cairo (if installed)'], ['Amiri', 'Amiri (if installed)'], ['Noto Naskh Arabic', 'Noto Naskh Arabic (if installed)']
    ];
    function billGetFont() { try { return localStorage.getItem(BILL_FONT_KEY) || ''; } catch (_) { return ''; } }
    function billFontCss() {
      const f = billGetFont().replace(/["'<>{};\\]/g, '').trim();
      return f ? '.page,.page *{font-family:"' + f + '",Tahoma,Arial,sans-serif !important}' : '';
    }
    function billFontInit() {
      const sel = document.getElementById('bill-font-select'), box = document.getElementById('bill-font-custom');
      if (!sel || sel.dataset.ready) return;
      sel.dataset.ready = '1';
      const cur = billGetFont(), known = BILL_FONTS.some(x => x[0] === cur);
      sel.innerHTML = BILL_FONTS.map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '<option value="__custom">Other… (type a font name)</option>';
      sel.value = known ? cur : '__custom';
      if (box) { box.value = known ? '' : cur; box.classList.toggle('hidden', known); }
    }
    function billFontChanged(v) {
      const box = document.getElementById('bill-font-custom');
      if (box) box.classList.toggle('hidden', v !== '__custom');
      if (v === '__custom') { if (box) box.focus(); return; }
      try { localStorage.setItem(BILL_FONT_KEY, v); } catch (_) {}
    }
    function billFontCustomChanged(v) { try { localStorage.setItem(BILL_FONT_KEY, String(v || '').trim()); } catch (_) {} }
    function billPrintInvoice(input) {
      const list = input.pages || [input];
      const ar = v => String(v ?? '').replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
      const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      const num = n => ar((Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace('.', ','));   // 349,20 like the paper calculations
      const buildPage = (inv, isLast) => {
        const dt = inv.date, dateText = ar(dt.getDate() + '/' + (dt.getMonth() + 1) + '/' + dt.getFullYear());
        const pieces = inv.lines.reduce((a, l) => a + (Number(l.count) || 0), 0);
        const calc = !!inv.calc;
        const rowCount = calc ? Math.max(14, inv.lines.length * 2 + 5) : Math.max(20, inv.lines.length + 4);
        const results = inv.lines.map(l => (Number(l.area) || 0) * (Number(l.count) || 0));
        const totalM2 = results.reduce((a, b) => a + b, 0);
        const ppm = Number(inv.pricePerMeter) || 0;
        const sg = t => '<span class="sg">' + t + '</span>';
        const unit = t => '<small class="sg un" dir="rtl">' + t + '</small>';
        const calcCell = t => calc ? '<td class="calc">' + t + '</td>' : '';
        // the running sum written under the table in the paper form: results, a line, the total m², then × price
        let sumBlock = '';
        if (calc) {
          const L = '<td class="lbl"></td>';   // label column on the left: the المجموع label used to be cut off on the right edge
          sumBlock = '<table class="sumt">' +
            results.map((r, i) => '<tr>' + L + '<td class="op">' + (i ? '+' : '') + '</td><td class="v">' + num(r) + '</td></tr>').join('') +
            '<tr class="ln"><td class="lbl">المجموع</td><td class="op"></td><td class="v tot">' + sg(num(totalM2)) + unit('م²') + '</td></tr>' +
            (ppm > 0 ? '<tr>' + L + '<td class="op">×</td><td class="v">' + sg(num(ppm)) + unit('سعر المتر') + '</td></tr>' +
                       '<tr class="ln">' + L + '<td class="op"></td><td class="v tot">' + sg(num(totalM2 * ppm)) + unit('جم') + '</td></tr>' : '') +
            '</table>';
        }
        let rows = inv.lines.map((l, i) =>
          '<tr><td class="c">' + ar(String(l.count).replace(".", ",")) + '</td><td class="c lat">' + esc(inv.grade) + '</td><td class="c lat">' + ar(String(l.label).replace(/\*/g, '‎×‎')) + '</td>' +
          calcCell(sg(ar(String(l.count).replace(".", ","))) + sg('×') + sg(num(l.area)) + sg('=') + '<b class="sg">' + num(results[i]) + '</b>' + unit('م²')) + '</tr>').join('');
        // handwritten-style note under the items, like the paper form: "<n> قطعة"
        rows += '<tr class="sep"><td class="c note">' + ar(String(Math.round(pieces * 100) / 100).replace('.', ',')) + ' قطعة</td><td class="c"></td><td class="c"></td>' +
          // the addition sits right under the calculations: one tall cell spanning the empty rows
          (calc ? '<td class="calc sumcell" rowspan="' + (rowCount - inv.lines.length) + '">' + sumBlock + '</td>' : '') + '</tr>';
        for (let i = inv.lines.length + 1; i < rowCount; i++) rows += '<tr><td class="c"></td><td class="c"></td><td class="c"></td></tr>';
        // last receipt of "print all": the receipt totals added together
        let grand = '';
        if (inv.grandTotals && inv.grandTotals.length) {
          const g = inv.grandTotals, sum = g.reduce((a, b) => a + (Number(b) || 0), 0);
          grand = '<table class="sumt grand"><tr><td class="gt" colspan="2">إجمالي كل الفواتير (' + ar(g.length) + ')</td></tr>' +
            g.map((t, i) => '<tr><td class="op">' + (i ? '+' : '') + '</td><td class="v">' + num(t) + '</td></tr>').join('') +
            '<tr class="ln"><td class="op">=</td><td class="v tot big">' + num(sum) + '</td></tr></table>';
        }
        return '<section class="page' + (isLast ? ' last' : '') + '">' +
          '<h1>' + esc(inv.title || 'فاتورة') + '</h1>' +
          '<div class="meta"><span>تحرير في:</span><span class="num" dir="ltr" style="display:inline-flex;flex-direction:row;direction:ltr;unicode-bidi:isolate;white-space:nowrap">' + dateText.split('/').map(x => '<span style="display:inline-block;unicode-bidi:isolate;line-height:1.2;letter-spacing:0">' + x + '</span>').join('<span style="display:inline-block;padding:0 .35em;font-family:Arial,Tahoma,sans-serif;font-weight:400;line-height:1.2">/</span>') + '</span></div>' +
          '<div class="meta"><span>المطلوب من السيد /</span><span class="dots">' + esc(inv.customer) + '</span>' + (inv.model ? '<span class="mdl"><span>الموديل /</span><span class="dots">' + esc(inv.model) + '</span></span>' : '') + '</div>' +
          '<table' + (calc ? ' class="withcalc"' : '') + '><colgroup>' + (calc
            ? '<col style="width:14%"><col style="width:10%"><col style="width:33%"><col style="width:43%">'
            : '<col style="width:14%"><col style="width:14%"><col style="width:72%">') + '</colgroup>' +
          '<thead><tr><th>العدد</th><th>فئة</th><th>الصنف</th>' + (calc ? '<th class="calc"></th>' : '') + '</tr></thead><tbody>' + rows + '</tbody>' +
          // the invoice shows quantities only; the price is never printed in the الاجمالي cell
          '<tfoot><tr><td colspan="2">الاجمالي</td><td></td>' + (calc ? '<td class="calc"></td>' : '') + '</tr></tfoot></table>' +
          (grand ? '<div class="sums">' + grand + '</div>' : '') + '</section>';
      };
      const css = '@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#000}' +
        'html,body{width:186mm;direction:ltr}.page{direction:rtl}body{font-family:Tahoma,Arial,sans-serif}.num,td.c{font-family:"Cairo",Tahoma,Arial,sans-serif}' +
        '.page{padding:6mm 4mm;break-after:page;page-break-after:always}.page.last{break-after:auto;page-break-after:auto}' +
        'h1{text-align:center;font-size:26pt;margin:2mm 0 8mm;font-weight:800}' +
        '.meta{display:flex;align-items:baseline;gap:2mm;white-space:nowrap;font-size:14pt;font-weight:700;margin:0 0 5mm}.meta .num{font-size:16pt}.meta .dots{display:block;flex:1 1 auto;min-width:0;overflow:hidden;border-bottom:1.5px dotted #000;padding:0 3mm;font-weight:600;min-height:1.3em}.meta .mdl{display:flex;flex:0 0 46%;align-items:baseline;gap:2mm}' +
        'h1,.meta,table,th,td,.sumt td,.sums{line-height:1.2 !important}.meta{margin-bottom:4mm;align-items:flex-end}td{overflow:hidden}' +
        '.meta .dots{overflow:visible !important;white-space:normal !important;line-height:1.8 !important;padding-bottom:1mm !important;min-height:1.8em !important}.meta .mdl{align-items:flex-end}' +
        'table{width:100%;border-collapse:collapse;table-layout:fixed;border:2px solid #000;break-inside:avoid;page-break-inside:avoid}' +
        'th{border:1.5px solid #000;font-size:15pt;font-weight:800;padding:2mm;text-align:center}' +
        'td{border-left:1.5px solid #000;border-right:1.5px solid #000;border-bottom:1px solid #777;height:8.6mm;font-size:16.5pt;font-weight:700;padding:0 2mm}' +
        'td.c{text-align:center}td.lat{direction:ltr}td.note{font-weight:700;white-space:nowrap;font-size:15pt}tr.sep td{border-top:2px solid #000}' +
        'tfoot td{border:2px solid #000;height:12mm;font-size:12pt;font-weight:800;text-align:center}' +
        'table.withcalc{border:none}table.withcalc th{border:1.5px solid #000}table.withcalc th.calc{border:none;background:none}' +
        'td.calc{border:none !important;text-align:right;direction:ltr;unicode-bidi:normal;font-family:"Cairo",Tahoma,Arial,sans-serif;font-size:14.5pt;font-weight:600;padding:0 1.5mm 0 0;white-space:nowrap}td.calc small{font-size:11pt;font-weight:700}td.calc b{font-weight:800}' +
        '.sg{display:inline-block;unicode-bidi:isolate;direction:ltr;margin:0 .9mm;white-space:nowrap}.sg.un{direction:rtl;margin-left:2mm}' +
        'tr.sep td.calc{border-top:none !important}table.withcalc tfoot td.calc{border:none}' +
        '.sums{direction:ltr;display:flex;justify-content:flex-end;align-items:flex-start;margin-top:5mm}td.sumcell{vertical-align:top;unicode-bidi:normal !important;padding:2.5mm 1.5mm 0 0 !important;white-space:normal !important;font-size:14pt}td.sumcell .sumt{margin-left:auto}' +
        '.sumt{width:auto !important;border:none !important;font-family:"Cairo",Tahoma,Arial,sans-serif;font-size:14pt;font-weight:700;border-collapse:collapse}' +
        '.sumt td{border:none !important;height:auto !important;padding:0 1.2mm !important;font-size:14pt !important;text-align:right;direction:ltr}.sumt td.op{width:6mm;text-align:center}' +
        '.sumt tr.ln td.v{border-top:2px solid #000 !important}.sumt td.tot{font-weight:800}.sumt small{font-size:9pt;font-weight:600}.sumt td.v{white-space:nowrap}.sumt td.lbl{direction:rtl;unicode-bidi:normal;font-size:11pt;font-weight:700;padding:0 1mm 0 0 !important;white-space:nowrap;vertical-align:bottom}' +
        '.sumt td.gt{direction:rtl !important;text-align:center !important;font-size:11pt !important;font-weight:800;border-bottom:1.5px solid #000 !important;padding-bottom:1mm !important}' +
        '.sumt td.big{font-size:17pt !important}tr{break-inside:avoid}' + billFontCss();
      // WhatsApp share PDF: all fonts 15% smaller (print stays the same size)
      const isShare = !!(__shareAt && Date.now() - __shareAt < 20000);
      const cssOut = isShare ? css.replace(/font-size:\s*([\d.]+)pt/g, (m, n) => 'font-size:' + (Math.round(parseFloat(n) * 0.85 * 100) / 100) + 'pt') : css;
      const html = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>' + esc(list[0].title || 'فاتورة') + '</title>' +
        '<style>' + cssOut + '</style></head><body>' +
        list.map((inv, i) => buildPage(inv, i === list.length - 1)).join('') + '</body></html>';
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.cssText = 'position:fixed;left:-20000px;top:0;width:186mm;height:1123px;border:0;visibility:hidden';
      document.body.appendChild(iframe);
      let done = false, started = false;
      const cleanup = () => { if (done) return; done = true; iframe.remove(); };
      const doc = iframe.contentDocument;
      doc.open(); doc.write(html); doc.close();
      const go = () => {
        if (started || done) return; started = true;
        try { outputDoc(iframe.contentWindow, cleanup); } catch (_) { cleanup(); alert('Unable to open printing. Please try again.'); }
      };
      iframe.contentWindow.onafterprint = cleanup;
      // give the web font a moment to load (offline: prints with the fallback font)
      const waits = Array.from(doc.querySelectorAll('link[rel=stylesheet]')).map(l => new Promise(r => { l.onload = l.onerror = r; setTimeout(r, 2500); }));
      Promise.all(waits)
        .then(() => Promise.race([doc.fonts ? doc.fonts.ready : null, new Promise(r => setTimeout(r, 1500))]))
        .catch(() => {})
        .then(() => setTimeout(go, 100));
    }
    function billRemove(i) { const st = billLoad(); st.bills.splice(i, 1); billSave(st); billRefresh(); }
    function billClearAll() { const st = billLoad(); st.bills = []; billSave(st); billRefresh(); }

    // ---- "Num cars in week" counter (Home page). The week starts on Saturday. ----
    // Every Finish is logged with its date, so each month's PDF can show the cars of each week.
    var CARS_WEEK_KEY = 'paytrack_cars_week_v1';      // old format: {weekStart, count}
    var CARS_LOG_KEY = 'paytrack_cars_log_v1';        // list of 'YYYY-MM-DD', one per finished car
    function carsDateStr(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function carsWeekStartOf(dateStr) {
      const [y, m, d] = String(dateStr).split('-').map(Number);
      const dt = new Date(y, (m || 1) - 1, d || 1);
      dt.setDate(dt.getDate() - ((dt.getDay() + 1) % 7));
      return carsDateStr(dt);
    }
    function carsWeekStart() { return carsWeekStartOf(carsDateStr(new Date())); }
    function carsLogLoad() {
      let log = null;
      try { log = JSON.parse(localStorage.getItem(CARS_LOG_KEY) || 'null'); } catch (_) {}
      if (Array.isArray(log)) return log.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(String(x)));
      // first run: carry over the count from the older single-week counter
      log = [];
      try {
        const old = JSON.parse(localStorage.getItem(CARS_WEEK_KEY) || 'null');
        if (old && /^\d{4}-\d{2}-\d{2}$/.test(String(old.weekStart))) for (let i = 0; i < (Number(old.count) || 0); i++) log.push(old.weekStart);
      } catch (_) {}
      return log;
    }
    function carsLogSave(log) { try { localStorage.setItem(CARS_LOG_KEY, JSON.stringify(log)); } catch (_) {} renderHomeCars(); }
    function carsWeekGet() {
      const ws = carsWeekStart();
      return { weekStart: ws, count: carsLogLoad().filter(d => carsWeekStartOf(d) === ws).length };
    }
    var CARS_CLIENT_LOG_KEY = 'paytrack_cars_client_log_v1';
    function carsClientLogLoad() {
      try { const a = JSON.parse(localStorage.getItem(CARS_CLIENT_LOG_KEY) || '[]'); return Array.isArray(a) ? a.filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(String(x.date))) : []; } catch (_) { return []; }
    }
    // Client log with missing names filled from the saved bills of the same day (bills keep their customer).
    function carsClientEntries() {
      const entries = carsClientLogLoad();
      let bills = [];
      try { bills = (billLoad().bills || []); } catch (_) {}
      const pool = {};
      bills.forEach(b => { const n = String(b.customer || '').trim(); if (n && b.date) (pool[b.date] = pool[b.date] || []).push(n); });
      entries.forEach(x => { if (x.customer) { const a = pool[x.date], i = a ? a.indexOf(x.customer) : -1; if (i >= 0) a.splice(i, 1); } });
      return entries.map(x => {
        if (x.customer) return x;
        const a = pool[x.date];
        return a && a.length ? { date: x.date, customer: a.shift() } : x;
      });
    }
    function carsClientLogSave(a) { try { localStorage.setItem(CARS_CLIENT_LOG_KEY, JSON.stringify(a)); } catch (_) {} }
    function carsWeekAdd(delta, customer) {
      const log = carsLogLoad(), ws = carsWeekStart(), clientLog = carsClientLogLoad();
      if (delta > 0) {
        for (let i = 0; i < delta; i++) {
          const date = carsDateStr(new Date()); log.push(date);
          clientLog.push({ date, customer: String(customer || '').trim() });
        }
      } else {
        for (let i = 0; i < -delta; i++) {
          let idx = -1;
          log.forEach((d, k) => { if (carsWeekStartOf(d) === ws && (idx < 0 || d >= log[idx])) idx = k; });
          if (idx >= 0) {
            const removedDate = log[idx]; log.splice(idx, 1);
            let ci = -1;
            clientLog.forEach((x, k) => { if (x.date === removedDate && (ci < 0 || k > ci)) ci = k; });
            if (ci >= 0) clientLog.splice(ci, 1);
          }
        }
      }
      carsClientLogSave(clientLog); carsLogSave(log);
      return carsWeekGet().count;
    }
    function carsWeekReset() {
      const ws = carsWeekStart();
      carsLogSave(carsLogLoad().filter(d => carsWeekStartOf(d) !== ws));
      carsClientLogSave(carsClientLogLoad().filter(x => carsWeekStartOf(x.date) !== ws));
    }
    function renderHomeCars() {
      const el = document.getElementById('home-cars-week');
      const total = carsWeekGet().count;
      if (el) el.textContent = String(total);
      const breakdown = document.getElementById('home-cars-by-client');
      if (breakdown) {
        const ws = carsWeekStart(), entries = carsClientEntries().filter(x => carsWeekStartOf(x.date) === ws);
        const counts = {};
        entries.forEach(x => { const name = x.customer || 'Unnamed / previous cars'; counts[name] = (counts[name] || 0) + 1; });
        const namedTotal = Object.values(counts).reduce((a,b) => a+b, 0);
        if (total > namedTotal) counts['Unnamed / previous cars'] = (counts['Unnamed / previous cars'] || 0) + (total - namedTotal);
        const rows = Object.entries(counts).sort((a,b) => b[1]-a[1]).map(([name,count]) =>
          '<div class="flex justify-between gap-4 border-t border-slate-100 py-1"><span class="truncate">' + billEsc(name) + '</span><strong class="tabular-nums">' + count + '</strong></div>'
        ).join('');
        breakdown.innerHTML = rows ? '<div class="font-semibold mb-1">Cars by client this week</div>' + rows : '<div class="text-slate-400 mt-2">No finished cars this week yet.</div>';
      }
      try { renderHomeCarsMonth(); } catch (_) {}
    }
    // "Num cars in month": only the current calendar month is counted, so it starts again from 0 on the 1st.
    function renderHomeCarsMonth() {
      const el = document.getElementById('home-cars-month');
      if (!el) return;
      const month = carsDateStr(new Date()).slice(0, 7);
      const weeks = carsMonthWeeks(month);
      const total = weeks.reduce((a, w) => a + w.count, 0);
      el.textContent = String(total);
      const box = document.getElementById('home-cars-month-by-client');
      if (!box) return;
      const rows = carsMonthByClient(month, weeks).map(r =>
        '<div class="flex justify-between gap-4 border-t border-slate-100 py-1"><span class="truncate">' + (r.name === null ? 'Unnamed / previous cars' : billEsc(r.name)) + '</span><strong class="tabular-nums">' + r.total + '</strong></div>').join('');
      box.innerHTML = rows ? '<div class="font-semibold mb-1">Cars by client this month</div>' + rows : '<div class="text-slate-400 mt-2">No finished cars this month yet.</div>';
    }
    // Weeks (Saturday to Friday) that overlap the month 'YYYY-MM', with the cars finished inside that month.
    function carsMonthWeeks(month) {
      const [y, m] = String(month).split('-').map(Number);
      const last = new Date(y, m, 0).getDate();
      const log = carsLogLoad().filter(d => d.startsWith(month));
      const weeks = [];
      for (let day = 1; day <= last; day++) {
        const ds = y + '-' + String(m).padStart(2, '0') + '-' + String(day).padStart(2, '0');
        const ws = carsWeekStartOf(ds);
        let w = weeks.find(x => x.ws === ws);
        if (!w) { w = { ws, from: day, to: day, count: 0 }; weeks.push(w); }
        w.to = day;
      }
      weeks.forEach(w => { w.count = log.filter(d => carsWeekStartOf(d) === w.ws).length; });
      return weeks.map(w => ({ ws: w.ws, from: w.from, to: w.to, count: w.count }));
    }
    // Cars per client for each week of the month 'YYYY-MM' (+ month total per client).
    // Cars finished before client names were stored are shown as one 'unnamed / previous' row.
    function carsMonthByClient(month, weeks) {
      const UNNAMED = '__unnamed__';
      const rows = {};
      const bump = (name, wi) => {
        if (!rows[name]) rows[name] = { name, weeks: weeks.map(() => 0), total: 0 };
        rows[name].weeks[wi]++; rows[name].total++;
      };
      const named = weeks.map(() => 0);
      carsClientEntries().filter(x => x.date.startsWith(month)).forEach(x => {
        const wi = weeks.findIndex(w => w.ws === carsWeekStartOf(x.date));
        if (wi < 0) return;
        named[wi]++;
        bump(String(x.customer || '').trim() || UNNAMED, wi);
      });
      weeks.forEach((w, wi) => { for (let k = named[wi]; k < w.count; k++) bump(UNNAMED, wi); });
      return Object.values(rows).sort((a, b) => (a.name === UNNAMED) - (b.name === UNNAMED) || b.total - a.total || a.name.localeCompare(b.name))
        .map(r => ({ name: r.name === UNNAMED ? null : r.name, weeks: r.weeks, total: r.total }));
    }

    // ---- Days of vacation balance ([dayOfVac]) ----
    // Each employee has a yearly allowance (default 21 days, editable in Attendance).
    // Every day marked "Vacation" removes one day from the balance.
    const DEFAULT_VACATION_ALLOWANCE = 21;
    function vacationAllowanceOf(emp) {
      const n = Number(emp && emp.vacationAllowance);
      return Number.isFinite(n) && emp && emp.vacationAllowance !== '' && emp.vacationAllowance != null ? n : DEFAULT_VACATION_ALLOWANCE;
    }
    function vacationDaysTaken(emp) {
      if (!emp) return 0;
      const seen = new Set();
      let total = 0;
      const count = (dateStr, log) => {
        if (seen.has(dateStr)) return;
        seen.add(dateStr);
        if (String((log && log.status) || '') === 'Vacation') total++;
      };
      Object.entries(emp.dailyLogs || {}).forEach(([d, l]) => count(d, l));
      const archived = (getAttendanceArchive()[String(emp.id)]) || {};
      Object.entries(archived).forEach(([d, l]) => count(d, l));
      return total;
    }
    function vacationDaysRemaining(emp) { return vacationAllowanceOf(emp) - vacationDaysTaken(emp); }
    function setVacationAllowance(id, value) {
      const emp = employees.find(e => e.id === id);
      if (!emp) return;
      const n = Number(value);
      emp.vacationAllowance = Number.isFinite(n) && String(value).trim() !== '' ? n : DEFAULT_VACATION_ALLOWANCE;
      saveAllData({silent:true});
      refreshAfterAttendanceEdit();
    }

    // Sets the same attendance status for every employee shown in the Attendance table.
    function attendanceSelectAll(status) {
      if (!status) return;
      const list = employees.filter(matchesAttendanceSearch);
      if (!list.length) { showToast('No employees to update.', 'error'); return; }
      const holiday = isOfficialVacationDate(activeAttendanceDate);
      list.forEach(emp => {
        let st = status;
        if (holiday && status === 'Vacation') st = 'Not Recorded';
        updateDailyStatus(emp.id, activeAttendanceDate, st, true);
      });
      saveAllData({silent:true});
      refreshAfterAttendanceEdit();
      showToast(`${list.length} employee(s) set to ${status}.`, 'success');
    }

    function refreshAfterAttendanceEdit() {
      // Attendance edits affect attendance rows, payroll formulas, and summary stats;
      // the employee-rate panel, navigation, and other pages do not need rebuilding.
      renderAttendanceTable();
      renderPayrollTable();
      updateStatistics();
    }

    function updateDailyStatus(id, dateStr, status, skipRefresh = false) {
      const emp = employees.find(e => e.id === id);
      if (emp) {
        const log = getAttendanceLogForDate(emp, dateStr, true);
        if (isOfficialVacationDate(dateStr)) {
          if (status === 'Present' || status === 'Present Official Vacation') {
            log.status = 'Present Official Vacation';
            log.officialVacation = true;
            log.officialVacationMode = 'present';
            log.regularHours = Number(log.regularHours) > 0 ? Number(log.regularHours) : 8;
          } else if (status === 'Absent' || status === 'Absent Official Vacation') {
            log.status = 'Absent Official Vacation';
            log.officialVacation = true;
            log.officialVacationMode = 'absent';
          } else {
            log.status = status;
            log.officialVacationMode = '';
          }
          log.attendanceRecorded = status !== 'Not Recorded';
          if (!skipRefresh) saveAllData({silent:true});
          if (!skipRefresh) refreshAfterAttendanceEdit();
          return;
        }
        if (isFridayDate(dateStr) && status === 'Present' && !(Number(log.overtime) > 0)) {
          log.status = 'Friday Off';
          log.regularHours = 0;
        } else {
          log.status = status;
          log.attendanceRecorded = true;
          if (status === 'Friday Off') log.regularHours = 0;
          else if (status === 'Present' && isFridayDate(dateStr)) log.regularHours = 0;
        }
        if (!skipRefresh) { saveAllData({silent:true}); refreshAfterAttendanceEdit(); }
      }
    }

    function submitAttendanceToPayroll() {
      const dateStr = activeAttendanceDate;
      if (!dateStr) {
        showToast('Choose an attendance date first.', 'error');
        return;
      }

      const unrecorded = employees.filter(emp => {
        const log = getAttendanceLogForDate(emp, dateStr, false);
        return !log || !log.status || log.status === 'Not Recorded';
      });

      if (unrecorded.length && !confirm(
        `${unrecorded.length} employee(s) still have no attendance status for ${dateStr}. They will remain unrecorded and will NOT be counted as absent. Submit anyway?`
      )) return;

      let absentCount = 0;
      employees.forEach(emp => {
        const log = getAttendanceLogForDate(emp, dateStr, false);
        if (!log) return;
        if (log.status === 'Absent' && !isFridayDate(dateStr) && !isOfficialVacationDate(dateStr)) absentCount++;
        log.attendanceSubmitted = true;
        log.attendanceRecorded = log.status !== 'Not Recorded';
      });

      // Payroll formulas are month-scoped, so point the payroll view at the
      // month containing the date being submitted before recalculating.
      selectedPayrollMonth = attendanceMonthFromDate(dateStr);
      try {
        localStorage.setItem('paytrack_attendance_submitted_' + dateStr, '1');
      } catch (err) {
        showToast('Could not mark attendance as submitted: ' + err.message, 'error');
        return;
      }

      try {
        saveAllData({ silent: true });
        render();
        showToast(
          `Attendance for ${dateStr} saved. Payroll recalculated immediately. ${absentCount} absence(s) applied.`,
          'success'
        );
      } catch (err) {
        showToast('Attendance could not be saved: ' + err.message, 'error');
      }
    }

    function updateDailyOvertime(id, dateStr, overtimeVal) {
      const emp = employees.find(e => e.id === id);
      if (emp) {
        const log = getAttendanceLogForDate(emp, dateStr, true);
        log.overtime = parseFloat(overtimeVal) || 0;
        log.attendanceRecorded = true;
        if (isOfficialVacationDate(dateStr)) {
          saveAllData({silent:true});
          refreshAfterAttendanceEdit();
          return;
        }
        if (isFridayDate(dateStr)) {
          if (log.overtime > 0) {
            log.status = 'Present';
            log.regularHours = 0;
          } else if (!['Vacation','Absent','Present Official Vacation','Absent Official Vacation'].includes(log.status)) {
            log.status = 'Friday Off';
            log.regularHours = 0;
          }
        }
        saveAllData({silent:true});
        refreshAfterAttendanceEdit();
      }
    }

    function getAttendanceLogForHistory(emp, dateStr) {
      if (!emp) return null;
      const active = emp.dailyLogs || {};
      if (active[dateStr]) return active[dateStr];
      const archived = getAttendanceArchive();
      return archived[String(emp.id)]?.[dateStr] || null;
    }

    function attendanceStatusCode(log) {
      const status = log?.status || '';
      if (status === 'Present Official Vacation') return 'POV';
      if (status === 'Absent Official Vacation') return 'AOV';
      if (status === 'Friday Off') return 'OFF';
      if (status === 'Present') return 'P';
      if (status === 'Vacation') return 'V';
      if (status === 'Absent') return 'A';
      return '—';
    }

    function renderMonthlyGrid() {
      const headerTr = document.getElementById('monthly-table-header');
      const body = document.getElementById('monthly-table-body');
      // The Monthly Log is strictly the CURRENT calendar month.
      // It starts on day 1 and never carries the previous month into the view.
      const dates = [];
      const today = new Date();
      const year = today.getFullYear();
      const month = today.getMonth();
      const lastDayToShow = today.getDate();
      for (let day = 1; day <= lastDayToShow; day++) {
        const d = new Date(year, month, day);
        dates.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
      }

      headerTr.innerHTML = `<th class="p-2 text-center sticky left-0 bg-slate-50 min-w-[40px] shadow-sm z-10">#</th><th class="p-2 text-start sticky left-10 bg-slate-50 min-w-[150px] shadow-sm z-10">Employee</th>`;
      dates.forEach(dateStr => {
        headerTr.innerHTML += `<th class="p-2 text-center min-w-[50px] font-mono text-[10px]">${dateStr.slice(5)}</th>`;
      });

      body.innerHTML = '';
      employees.forEach((emp, index) => {
        let tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-50 transition';
        let html = `<td class="p-2 text-center sticky left-0 bg-white font-semibold text-slate-500 shadow-sm">${index + 1}</td><td class="p-2 sticky left-10 bg-white font-bold text-slate-900 shadow-sm truncate max-w-[150px]">${emp.name}</td>`;
        dates.forEach(dateStr => {
          const log = getAttendanceLogForHistory(emp, dateStr);
          const code = attendanceStatusCode(log);
          const bg = code === 'P' || code === 'POV' ? 'bg-emerald-100 text-emerald-800' : code === 'V' ? 'bg-blue-100 text-blue-800' : code === 'A' || code === 'AOV' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-500';
          const otText = log?.overtime ? `+${log.overtime}h` : '';
          html += `<td class="p-1 text-center"><div onclick="openDateFromMonthly('${dateStr}')" class="p-1 rounded cursor-pointer hover:bg-slate-100 transition"><span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${bg}">${code}</span>${otText ? `<div class="text-[9px] font-mono font-bold text-blue-600">${otText}</div>` : ''}</div></td>`;
        });
        tr.innerHTML = html;
        body.appendChild(tr);
      });
    }

    function openYearAttendanceModal(employeeId = null) {
      const modal = document.getElementById('year-attendance-modal');
      const content = document.getElementById('year-attendance-content');
      const subtitle = document.getElementById('year-attendance-subtitle');
      if (!modal || !content) return;
      const year = new Date().getFullYear();
      const selected = employeeId ? employees.find(e => e.id === employeeId) : null;
      subtitle.textContent = selected ? `Full ${year} attendance history for ${selected.name}.` : `Full ${year} attendance history for all employees.`;

      const list = selected ? [selected] : employees;
      if (!list.length) { content.innerHTML = '<div class="text-sm text-slate-500">No employees found.</div>'; }
      else {
        content.innerHTML = list.map(emp => {
          const rows = [];
          for (let month = 0; month < 12; month++) {
            const monthName = new Date(year, month, 1).toLocaleString(undefined, {month:'long'});
            const days = new Date(year, month + 1, 0).getDate();
            let present=0, absent=0, vacation=0, officialPresent=0, officialAbsent=0, fridayOff=0, overtime=0;
            for (let day=1; day<=days; day++) {
              const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
              const log = getAttendanceLogForHistory(emp,dateStr);
              if (!log) continue;
              if (log.status === 'Present') present++;
              else if (log.status === 'Absent') absent++;
              else if (log.status === 'Vacation') vacation++;
              else if (log.status === 'Present Official Vacation') officialPresent++;
              else if (log.status === 'Absent Official Vacation') officialAbsent++;
              else if (log.status === 'Friday Off') fridayOff++;
              overtime += Number(log.overtime)||0;
            }
            rows.push(`<tr class="border-b border-slate-100"><td class="p-2 font-semibold">${monthName}</td><td class="p-2 text-center">${present}</td><td class="p-2 text-center">${absent}</td><td class="p-2 text-center">${vacation}</td><td class="p-2 text-center">${officialPresent}</td><td class="p-2 text-center">${officialAbsent}</td><td class="p-2 text-center">${fridayOff}</td><td class="p-2 text-center font-semibold">${overtime.toFixed(1)}</td></tr>`);
          }
          return `<div class="mb-6 border border-slate-200 rounded-xl overflow-hidden"><div class="p-4 bg-slate-50 border-b font-bold text-slate-900">${emp.name}</div><div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="bg-white text-slate-500 text-xs uppercase"><th class="p-2 text-start">Month</th><th class="p-2">Present</th><th class="p-2">Absent</th><th class="p-2">Vacation</th><th class="p-2">Present Official Vacation</th><th class="p-2">Absent Official Vacation</th><th class="p-2">Fridays Off</th><th class="p-2">Overtime Hrs</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></div>`;
        }).join('');
      }
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      try { lucide.createIcons(); } catch (_) {}
    }

    function closeYearAttendanceModal() {
      const modal = document.getElementById('year-attendance-modal');
      if (!modal) return;
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }

    function openDateFromMonthly(dateStr) {
      activeAttendanceDate = dateStr;
      toggleMonthlyModal(false);
      switchTab('attendance');
    }

    function updateStatistics() {
      let totalCost = 0;
      let totalTax = 0;

      employees.forEach(emp => {
        const { grossPay, tax } = calculateEmployeeMetrics(emp);
        totalCost += grossPay;
        totalTax += tax;
      });

      document.getElementById('stat-total').textContent = `${currencySymbol} ${totalCost.toFixed(2)}`;
      document.getElementById('stat-count').textContent = employees.length;
      document.getElementById('stat-tax').textContent = `${currencySymbol} ${totalTax.toFixed(2)}`;
    }

    // "نوفمبر 2026" for the selected payroll month, used as the heading of printed sheets.
    function printMonthLabel() {
      const names = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
      const parts = String(selectedPayrollMonth || getCurrentMonthStr()).split('-');
      const idx = Number(parts[1]) - 1;
      return (names[idx] || '') + ' ' + (parts[0] || '');
    }

    // PDF export uses the same clean print layout; select "Save as PDF" in the browser dialog.
    function sharePayrollAsPdf() { shareMode(() => printPayrollSheet()); }
    function shareEmployeeDetailsAsPdf() { shareMode(() => printEmployeeDetailsSheet()); }

    function printPayrollSheet() {
      // Build a completely isolated print document containing ONLY the payroll table.
      // This avoids relying on dashboard/sidebar visibility rules in the main page.
      const sourceTable = document.getElementById('payroll-table-header')?.closest('table');
      if (!sourceTable) {
        alert('Payroll table is not ready yet. Please wait for it to load and try again.');
        return;
      }

      const table = sourceTable.cloneNode(true);
      const payrollColumnCount = Math.max(table.querySelectorAll('thead th').length, 1);
      const payrollPrintFontPt = Math.max(5.8, Math.min(10, 10.5 - Math.max(0, payrollColumnCount - 8) * 0.42));

      // Convert editable controls to their currently displayed values for printing.
      table.querySelectorAll('input, textarea, select').forEach(control => {
        const value = control.tagName === 'SELECT'
          ? (control.options[control.selectedIndex]?.text || '')
          : (control.value ?? control.textContent ?? '');
        const span = document.createElement('span');
        span.textContent = value;
        control.replaceWith(span);
      });

      // In the payroll table, the employee-name button is interactive but its
      // text is the actual employee name. Preserve that text for printing and
      // remove the secondary job-position line from the employee cell.
      table.querySelectorAll('td.employee-cell').forEach(cell => {
        const nameButton = cell.querySelector('button');
        const employeeName = nameButton ? nameButton.textContent.trim() : '';
        cell.textContent = employeeName;
      });

      // Remove remaining interactive-only controls/icons; the printed output is a clean table.
      table.querySelectorAll('button, [data-lucide], svg').forEach(node => node.remove());

      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument;
      doc.open();
      doc.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Payroll</title>
<style>
  @page { size: A4 landscape; margin: 5mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; background: #fff; color: #000; }
  body { font-family: Tahoma, Arial, sans-serif; }
  table { width: 100% !important; max-width: 100% !important; border-collapse: collapse !important; table-layout: auto; direction: rtl; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th, td { border: 1px solid #9ca3af !important; padding: 2px 3px !important; color: #000 !important; background: #fff !important; font-size: ${payrollPrintFontPt}pt !important; line-height: 1.08 !important; text-align: center; vertical-align: middle; white-space: normal !important; overflow-wrap: anywhere; word-break: break-word; }
  th { font-weight: 700; }
  body { padding: 2mm; }
  body::before { content: ""; position: fixed; top: 0; right: 0; bottom: 0; left: 0; border: 2px solid #111; pointer-events: none; }
  .pt-month-title { text-align: center; font-size: 13pt; font-weight: 800; margin: 0 0 3mm; direction: rtl; }
  @media print { html, body { width: 100%; } }
</style>
</head>
<body>
<div class="pt-month-title">${printMonthLabel()}</div>


</body>
</html>`);
      doc.close();
      doc.body.appendChild(table);

      // Cars finished in each week of this month (from the Bill Calculator's Finish button).
      try {
        const month = String(selectedPayrollMonth || getCurrentMonthStr());
        const weeks = carsMonthWeeks(month);
        const mm = month.split('-')[1].replace(/^0/, '');
        const total = weeks.reduce((a, w) => a + w.count, 0);
        const box = doc.createElement('div');
        box.setAttribute('dir', 'rtl');
        box.style.cssText = 'margin-top:4mm;font-family:Tahoma,Arial,sans-serif;';
        const cell = 'border:1px solid #9ca3af !important;padding:3px 10px !important;text-align:center;font-size:10pt !important;';
        const byClient = carsMonthByClient(month, weeks);
        const clientRows = byClient.map(r =>
          '<tr><td style="' + cell + 'text-align:right">' + (r.name === null ? 'غير مسمى / سيارات سابقة' : billEsc(r.name)) + '</td>' +
          r.weeks.map(c => '<td style="' + cell + '">' + (c || '') + '</td>').join('') +
          '<td style="' + cell + 'font-weight:700">' + r.total + '</td></tr>').join('');
        box.innerHTML = '<div style="font-weight:800;font-size:10pt;margin:0 0 1.5mm;text-align:center">عدد السيارات في كل أسبوع — ' + printMonthLabel() + '</div>' +
          '<table style="width:auto !important;max-width:none !important;margin:0 auto;border-collapse:collapse;direction:rtl"><tr>' +
          '<th style="' + cell + 'background:#f1f5f9">' + (byClient.length ? 'العميل / الأسبوع' : 'الأسبوع') + '</th>' +
          weeks.map(w => '<th style="' + cell + 'background:#f1f5f9">' + w.from + '–' + w.to + '/' + mm + '</th>').join('') +
          '<th style="' + cell + 'background:#e2e8f0">الإجمالي</th></tr>' + clientRows + '<tr>' +
          '<td style="' + cell + 'font-weight:800;background:#f8fafc">' + (byClient.length ? 'إجمالي السيارات' : 'السيارات') + '</td>' +
          weeks.map(w => '<td style="' + cell + 'font-weight:700;background:#f8fafc">' + w.count + '</td>').join('') +
          '<td style="' + cell + 'font-weight:800;background:#f8fafc">' + total + '</td></tr></table>';
        doc.body.appendChild(box);
      } catch (err) { console.warn('Cars summary skipped', err); }

      // Weaver production month summary: total bont recorded per employee in 8-hour shifts.
      try {
        const month = String(selectedPayrollMonth || getCurrentMonthStr());
        const production = weaverProductionMonthTotals(month);
        const box = doc.createElement('div');
        box.setAttribute('dir', 'rtl');
        box.style.cssText = 'margin-top:5mm;font-family:Tahoma,Arial,sans-serif;';
        const cell = 'border:1px solid #9ca3af !important;padding:4px 12px !important;text-align:center;font-size:10pt !important;';
        const sumB=production.reduce((s,r)=>s+r.total,0),sumH=production.reduce((s,r)=>s+r.overtimeHours,0),sumX=production.reduce((s,r)=>s+r.overtimeBont,0);
        box.innerHTML='<div style="font-weight:800;text-align:center">إنتاج النساجين — الإنتاج والوقت الإضافي والماكينات — '+printMonthLabel()+'</div>'+
        '<table style="width:auto;margin:0 auto;border-collapse:collapse;direction:rtl"><tr><th style="'+cell+'">اسم الموظف</th><th style="'+cell+'">الماكينات</th><th style="'+cell+'">بونت الوردية</th><th style="'+cell+'">ساعات إضافية</th><th style="'+cell+'">بونت إضافي</th></tr>'+
        production.map(r=>'<tr><td style="'+cell+'">'+billEsc(r.name)+'</td><td style="'+cell+'">'+billEsc(r.machines||'—')+'</td><td style="'+cell+'">'+r.total+'</td><td style="'+cell+'">'+r.overtimeHours+'</td><td style="'+cell+'">'+r.overtimeBont+'</td></tr>').join('')+
        '<tr><td style="'+cell+'" colspan="2">الإجمالي</td><td style="'+cell+'">'+sumB+'</td><td style="'+cell+'">'+sumH+'</td><td style="'+cell+'">'+sumX+'</td></tr></table>';
        doc.body.appendChild(box);
      } catch (err) { console.warn('Weaver production summary skipped', err); }

      let finished = false;
      let started = false;
      const doPrint = () => {
        if (finished || started) return;
        started = true;
        try {
          outputDoc(iframe.contentWindow, cleanup);
        } catch (error) {
          cleanup();
          alert('Unable to open printing. Please try again.');
        }
      };
      const cleanup = () => {
        if (finished) return;
        finished = true;
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      };
      iframe.onload = () => {
        iframe.contentWindow.onafterprint = cleanup;
        setTimeout(doPrint, 100);
      };
      // Fallback for browsers that do not fire iframe.onload after document.write.
      setTimeout(doPrint, 500);
    }

    function printEmployeeDetailsSheet() {
      // Employee Details is intentionally rendered as a normal Arabic/RTL
      // payroll-style table, matching the compact spreadsheet layout requested.
      // The first visual column is the row number on the far right, followed by
      // employee name and the remaining payroll columns.
      const payrollCols = (columns || []).filter(c => {
        if (!c || !c.visible || c.id === 'actions') return false;
        const id = String(c.id || '').trim().toLowerCase();
        const title = String(c.title || '').trim();
        // Employee Details omits absence, while Payroll itself is unchanged.
        if (title === 'غياب' || id === 'absence' || id === 'absent' || id === 'absencedays') return false;
        if (/(^|\s)غياب(\s|$)/.test(title)) return false;
        return true;
      });

      // Always put the row number first in logical RTL order so it appears on
      // the far right, like the reference image.
      const detailCols = [{id:'index', title:'م', visible:true}, ...payrollCols.filter(c => c.id !== 'index')];
      const filteredEmps = (employees || []).filter(matchesSearch);
      const title = 'بيانات الموظفين';
      const toArabicDigits = value => String(value ?? '').replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

      const valueFor = (emp, col, index) => {
        let value = '';
        if (col.id === 'index') value = String(index + 1);
        else if (col.id === 'employee') value = emp.name || '';
        else if (col.id === 'attendance') value = ((emp.dailyLogs && emp.dailyLogs[activeAttendanceDate]) || {status:'Present'}).status || 'Present';
        else if (col.id === 'hours') value = emp.hours ?? 0;
        else if (col.id === 'overtimeRate') {
          const r = Number(emp.overtimeRate);
          value = Number.isFinite(r) ? r : (Number(emp.rate) || 0) * 1.5;
        }
        else if (col.id === 'grossPay') value = currencySymbol + ' ' + calculateEmployeeMetrics(emp).grossPay.toFixed(2);
        else if (col.id === 'tax') value = '-' + currencySymbol + ' ' + calculateEmployeeMetrics(emp).tax.toFixed(2);
        else if (col.id === 'netPay') value = currencySymbol + ' ' + calculateEmployeeMetrics(emp).netPay.toFixed(2);
        else {
          const mode = col.mode || (col.type === 'formula' ? 'formula' : 'native');
          if (mode === 'formula') {
            const n = Number(evaluateFormula(col.formula || '0', emp));
            value = Number.isFinite(n) ? n.toFixed(2) : '0.00';
          } else {
            value = (emp.customData && emp.customData[col.id]) ?? '';
          }
        }
        return toArabicDigits(value);
      };

      function employeePrintArabicLabel(col) {
        const id = String((col && col.id) || '').trim().toLowerCase();
        const rawTitle = String((col && col.title) || '').trim();
        const byId = {
          index:'م', employee:'اسم الموظف', basicsalary:'اساسي', incentives:'حوافز', attendance:'الحضور', department:'القسم',
          hours:'الساعات', rate:'سعر الساعة', overtimeRate:'سعر ساعة الإضافي',
          overtimeHours:'ساعات إضافية', overtimePay:'إضافي', basic:'الأساسي',
          basicsalary:'الأساسي', base:'الأساسي', basesalary:'الأساسي',
          incentive:'حوافز', incentives:'حوافز', bonus:'حوافز', bonuses:'حوافز',
          regularitybonus:'انتظام', officialvacationpay:'اجازات رسمية', vacationbonus:'مكافأة أجازات',
          advance:'سلفة', insurance:'تأمينات', absencededuction:'غياب', deductions:'المستقطع', total:'المجموع', actions:'الإجراءات'
        };
        if (byId[id]) return byId[id];
        if (/[\u0600-\u06FF]/.test(rawTitle)) return rawTitle;
        const normalized = rawTitle.toLowerCase().replace(/\s+/g, ' ');
        const replacements = [
          [/employee/i,'الاسم'], [/attendance|daily status|status/i,'الحضور'],
          [/department/i,'الأساسي'], [/^hours?$/i,'حوافز'],
          [/^basic$|^basic salary$|^base$|^base salary$|^the basic$/i,'الأساسي'],
          [/^incentive$|^incentives$|^bonus$|^bonuses$/i,'حوافز'],
          [/overtime hourly rate|overtime rate/i,'سعر ساعة الإضافي'],
          [/hourly rate|salary|rate/i,'سعر الساعة'], [/overtime hours?|ot hours?/i,'ساعات إضافية'],
          [/overtime pay|\bextra\b|\bovertime\b/i,'إضافي'],
          [/vacation.*bonus|leave.*bonus/i,'مكافأة إجازات'], [/official vacation/i,'عطلات رسمية'],
          [/vacation|leave/i,'إجازات'], [/regularity bonus|regularity|attendance bonus/i,'انتظام'],
          [/allowance/i,'بدل'], [/bonus/i,'مكافأة'], [/incentive/i,'حوافز'],
          [/meal|meals/i,'وجبات'], [/gross pay|gross|total pay|total/i,'الإجمالي'],
          [/tax deduction|tax|insurance|social insurance/i,'التأمينات'],
          [/net pay|net salary|net/i,'الصافي'], [/phone|mobile/i,'الهاتف'],
          [/address/i,'العنوان'], [/role|job title|position/i,'الوظيفة'], [/action|actions/i,'الإجراءات']
        ];
        for (const [rx, ar] of replacements) if (rx.test(normalized)) return ar;
        return 'عمود مخصص';
      }

      const escape = typeof escapePrintText === 'function'
        ? escapePrintText
        : (v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])));

      const colCount = Math.max(detailCols.length, 1);
      const employeeHeaderFontPt = Math.max(6.2, Math.min(10, 11 - Math.max(0, colCount - 7) * 0.42));
      const employeeValueFontPt = Math.max(7, Math.min(11, 12 - Math.max(0, colCount - 7) * 0.42));
      const totalColIndex = detailCols.findIndex(col => {
        const raw = String(col?.title || '').trim().toLowerCase();
        const id = String(col?.id || '').trim().toLowerCase();
        return raw === 'المجموع' || raw === 'الإجمالي' || /(^|\b)(total|gross|sum)(\b|$)/i.test(raw) || ['grosspay','total','sum','netpay'].includes(id);
      });
      const totalWeight = totalColIndex >= 0 ? 2.0 : 1;
      const regularCount = totalColIndex >= 0 ? Math.max(colCount - 1, 1) : colCount;
      const regularWidth = 100 / (regularCount + (totalColIndex >= 0 ? totalWeight : 0));
      const printWidths = detailCols.map((_, idx) =>
        (idx === totalColIndex ? regularWidth * totalWeight : regularWidth).toFixed(5) + '%'
      );

      // Employee Details is printed as separate employee blocks: the Arabic
      // column names are directly above that employee's values, as requested.
      const employeeBlocksHtml = filteredEmps.map((emp, i) => {
        const cutLine = i < filteredEmps.length - 1 ? '<div class="cut-line"><span>&#9986;</span></div>' : '';
        const headers = detailCols.map((col, ci) =>
          `<th style="width:${printWidths[ci]};">${escape(employeePrintArabicLabel(col))}</th>`
        ).join('');
        const values = detailCols.map((col, ci) =>
          `<td class="${col.id === 'employee' ? 'name-cell' : ''}" style="width:${printWidths[ci]};">${escape(valueFor(emp, col, i))}</td>`
        ).join('');
        return `
          <div class="employee-block">
            <table class="employee-table" dir="rtl">
              <colgroup>${detailCols.map((_, ci) => `<col style="width:${printWidths[ci]};">`).join('')}</colgroup>
              <thead><tr>${headers}</tr></thead>
              <tbody><tr>${values}</tr></tbody>
            </table>
            ${cutLine}
          </div>`;
      }).join('');

      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.position = 'fixed'; iframe.style.left = '-20000px'; iframe.style.top = '0';
      iframe.style.width = '1200px'; iframe.style.height = '900px'; iframe.style.border = '0'; iframe.style.visibility = 'hidden';
      document.body.appendChild(iframe);

      let finished = false;
      const cleanup = () => {
        if (finished) return;
        finished = true;
        if (iframe && iframe.parentNode) iframe.parentNode.removeChild(iframe);
      };

      const doc = iframe.contentDocument;
      doc.open();
      doc.write(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>PayTrack — ${escape(title)}</title>
<style>
  @page { size: A4 landscape; margin: 4mm; }
  * { box-sizing: border-box; }
  html, body { margin:0; padding:0; width:100%; max-width:100%; background:#fff; color:#111827; }
  body { font-family: Arial, Tahoma, sans-serif; direction:rtl; }
  .sheet { width:100%; max-width:100%; margin:0; padding:0; }
  .title { text-align:center; font-size:20pt; font-weight:800; margin:0 0 6mm; }
  body { padding:7mm 7mm 5mm; }
  body::before { content:""; position:fixed; top:0; right:0; bottom:0; left:0; border:2px solid #111827; pointer-events:none; }
  .table-wrap { width:100%; overflow:visible; }
  .employee-block { width:100%; margin:0; padding:0 0 0; break-inside:avoid; page-break-inside:avoid; }
  .cut-line { position:relative; height:14mm; margin:0; }
  .cut-line::before { content:""; position:absolute; left:0; right:0; top:50%; border-top:1.5px dotted #111827; }
  .cut-line span { position:absolute; top:50%; right:3mm; transform:translateY(-52%); background:#fff; padding:0 2mm; font-size:12pt; line-height:1; direction:ltr; }
  table.employee-table {
    width:100%; max-width:100%; table-layout:fixed; border-collapse:collapse; border-spacing:0;
    direction:rtl; margin:0; break-inside:avoid; page-break-inside:avoid;
  }
  table.employee-table th, table.employee-table td {
    border:1px solid #64748b; padding:1.1mm 0.8mm; font-size:${employeeValueFontPt}pt; line-height:1.08;
    text-align:center; vertical-align:middle; overflow:hidden; overflow-wrap:anywhere;
    word-break:break-word; white-space:normal;
  }
  table.employee-table th { font-weight:800; font-size:${employeeHeaderFontPt}pt; background:#f1f5f9; color:#111827; }
  table.employee-table td { font-weight:600; direction:rtl; unicode-bidi:plaintext; }
  table.employee-table td.name-cell { text-align:right; font-weight:700; }
  table.employee-table td:not(.name-cell) { direction:ltr; }
  table.employee-table tr:nth-child(even) td { background:#fafafa; }
  thead { display:table-header-group; }
  tr { break-inside:avoid; page-break-inside:avoid; }
  .empty { text-align:center; font-size:10pt; padding:10mm 0; }
  @media print {
    html, body { width:100% !important; max-width:100% !important; overflow:visible !important; }
    table.employee-table { width:100% !important; table-layout:fixed !important; }
  }
</style>
</head>
<body>
  <div class="sheet">
    <div class="title">${escape(title)} — ${escape(toArabicDigits(printMonthLabel()))}</div>
    ${filteredEmps.length ? `
      <div class="table-wrap">
        ${employeeBlocksHtml}
      </div>
    ` : `<div class="empty">لا توجد بيانات موظفين</div>`}
  </div>
</body>
</html>`);
      doc.close();

      const doPrint = () => {
        if (finished) return;
        try { outputDoc(iframe.contentWindow, cleanup); }
        catch (err) { cleanup(); alert('Unable to open printing. Please try again.'); }
      };
      iframe.onload = () => setTimeout(doPrint, 120);
      iframe.contentWindow.onafterprint = cleanup;
      setTimeout(() => { if (document.body.contains(iframe) && !finished) doPrint(); }, 500);
    }

    function escapePrintText(value) {
      return String(value ?? "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#39;"
      }[ch]));
    }

    async function exportPayrollToExcel() {
      const sourceTable = document.getElementById('payroll-table-header')?.closest('table');
      if (!sourceTable) {
        alert('Payroll table is not ready yet. Please wait for it to load and try again.');
        return;
      }

      // Export the currently displayed payroll table, preserving the current
      // month, visible columns, calculated values, and current employee order.
      const table = sourceTable.cloneNode(true);
      table.querySelectorAll('input, textarea, select').forEach(control => {
        const value = control.tagName === 'SELECT'
          ? (control.options[control.selectedIndex]?.text || '')
          : (control.value ?? control.textContent ?? '');
        control.replaceWith(document.createTextNode(value));
      });
      table.querySelectorAll('td.employee-cell').forEach(cell => {
        const nameButton = cell.querySelector('button');
        if (nameButton) cell.textContent = nameButton.textContent.trim();
      });
      table.querySelectorAll('button, [data-lucide], svg').forEach(node => node.remove());
      table.querySelectorAll('tr').forEach(row => {
        Array.from(row.cells).forEach(cell => {
          if (cell.querySelector('button') || /actions|الإجراءات/i.test(cell.textContent.trim())) {
            if (cell.cellIndex === row.cells.length - 1) cell.remove();
          }
        });
      });

      const fileBase = `PayTrack_Payroll_${String(selectedPayrollMonth || getCurrentMonthStr()).replace(/[^0-9-]/g, '')}`;
      const ensureXlsx = () => window.XLSX ? Promise.resolve(window.XLSX) : Promise.reject(new Error('Offline: export as CSV'));

      try {
        const XLSX = await ensureXlsx();
        const workbook = XLSX.utils.table_to_book(table, { sheet: 'Payroll', raw: false });
        const sheet = workbook.Sheets.Payroll;
        if (sheet && sheet['!cols']) sheet['!cols'] = sheet['!cols'].map(col => ({ ...col, wch: Math.max(12, Math.min(24, col.wch || 14)) }));
        XLSX.writeFile(workbook, `${fileBase}.xlsx`);
      } catch (error) {
        // Offline-safe fallback: UTF-8 BOM CSV, which opens directly in Excel.
        const rows = Array.from(table.rows).map(row => Array.from(row.cells).map(cell => {
          const value = String(cell.innerText || cell.textContent || '').replace(/\s+/g, ' ').trim();
          return `"${value.replace(/"/g, '""')}"`;
        }).join(','));
        const csv = '\uFEFF' + rows.join('\r\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${fileBase}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        alert('Excel .xlsx could not be loaded, so the payroll was exported as an Excel-compatible CSV file.');
      }
    }

    function resetAdvanceColumn() {
      const cols = (Array.isArray(columns) ? columns : []).filter(c => c && (c.id === 'advance' || String(c.title || '').trim() === 'سلفة'));
      if (!cols.length) { alert('Column سلفة was not found.'); return; }
      if (!confirm('Reset all values in column سلفة to 0 for every employee?')) return;
      (employees || []).forEach(emp => {
        if (!emp) return;
        if (!emp.customData) emp.customData = {};
        cols.forEach(c => { if (typeof paytrackColumnMode === 'function' && paytrackColumnMode(c) === 'formula') return; emp.customData[c.id] = 0; });
      });
      try { saveAllData({ silent: true }); } catch (_) {}
      render();
      try { showToast('Column سلفة reset to 0.', 'success'); } catch (_) {}
    }

    function printAttendanceSheet() {
      const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
      const month = selectedPayrollMonth;
      let tp = 0, ta = 0, tv = 0;
      const rows = (employees || []).filter(Boolean).map((emp, i) => {
        let present = 0, absent = 0, vacation = 0;
        forEachAttendanceLogInMonth(emp, month, (dateStr, log) => {
          const st = String(log?.status || '');
          if (st === 'Vacation') vacation++;
          else if (isOfficialVacationDate(dateStr)) return;
          else if (st === 'Absent') { if (!isFridayDate(dateStr)) absent++; }
          else if (st === 'Present') present++;
        });
        tp += present; ta += absent; tv += vacation;
        return '<tr><td>' + (i + 1) + '</td><td class="nm">' + esc(emp.name) + '</td><td>' + present + '</td><td>' + absent + '</td><td>' + vacation + '</td></tr>';
      }).join('');
      let box = document.getElementById('paytrack-attendance-print');
      if (!box) { box = document.createElement('div'); box.id = 'paytrack-attendance-print'; document.body.appendChild(box); }
      box.innerHTML = '<h1>Attendance Summary — ' + esc(month) + '</h1>' +
        '<table><thead><tr><th>#</th><th>Employee</th><th>Present</th><th>Absent</th><th>Vacation</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="5">No employees</td></tr>') +
        '</tbody><tfoot><tr><td></td><td class="nm">Total</td><td>' + tp + '</td><td>' + ta + '</td><td>' + tv + '</td></tr></tfoot></table>';
      const prev = document.body.className;
      document.body.className = "bg-white font-sans text-slate-800 print-attendance-only";
      window.print();
      document.body.className = prev || "bg-slate-100 font-sans text-slate-800";
    }

    /*
      OPTIONAL REAL AI BACKEND
      ------------------------
      For true open-ended AI understanding, your server can expose a POST endpoint:
Request JSON:
        {
          message,
          app: "PayTrack",
          functions: [...function names...],
          data: { employees, columns, currencySymbol, taxRate, selectedPayrollMonth, activeAttendanceDate }
        }

      Response JSON:
        {
          reply: "Done...",
          actions: [
            { name: "tax", args: { value: 15 } },
            { name: "save", args: {} }
          ]
        }

      Keep the model/API key on the server — never put an OpenAI/API secret in this HTML.
    */

    // Start the app as soon as the document is parsed. Waiting for window.onload
    // also waited for optional CDN scripts, which could make payroll appear stuck.
    // Render payroll first; attendance and icon decoration are deferred until the
    // first paint so the main table becomes usable immediately.
    let paytrackStartupComplete = false;
    function initializePayTrackImmediately() {
      if (paytrackStartupComplete) return;
      paytrackStartupComplete = true;
      try {
        loadSavedData();
        loadThemePreferences();
        const datePicker = document.getElementById('attendance-date-picker');
        const dateBadge = document.getElementById('active-date-badge');
        const monthPicker = document.getElementById('payroll-month-select');
        if (datePicker) datePicker.value = activeAttendanceDate;
        if (dateBadge) dateBadge.textContent = `Date: ${activeAttendanceDate}`;
        if (monthPicker) monthPicker.value = selectedPayrollMonth;

        renderPaytrackTableSelector();
        const cycleBadge = document.getElementById('active-cycle-badge');
        if (cycleBadge) cycleBadge.textContent = `Active Cycle: ${selectedPayrollMonth}`;
        renderPayrollTable();
        renderEmployeeRatesPanel();
        updateStatistics();

        // Attendance is secondary to the payroll-first landing view. Render it
        // after the first frame; the normal render() path refreshes both views.
        const defer = window.requestIdleCallback || function (cb) { return setTimeout(cb, 40); };
        defer(function () {
          try { renderAttendanceTable(); } catch (err) { console.error('Attendance render failed:', err); }
          try { if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons(); } catch (_) {}
        }, { timeout: 700 });
      } catch (err) {
        console.error('PayTrack startup failed:', err);
        // Fallback to the full renderer so a partial startup does not leave the
        // interface blank if an optional panel encounters an unexpected error.
        try { render(); } catch (fallbackErr) { console.error('PayTrack render fallback failed:', fallbackErr); }
      }
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initializePayTrackImmediately, { once: true });
    } else {
      initializePayTrackImmediately();
    }
  

(function () {
  "use strict";

  /*
    Attendance Portal
    -----------------
    Open the same HTML file with:
      ?attendancePortal=1

    For real cross-device synchronization, set:

    GET  endpoint should return:
      { employees: [...], revision: 123 }

    POST endpoint accepts:
      {
        action: "sync" | "submitAttendance",
        employees,
        attendance,
        date,
        revision
      }

    The existing app remains fully functional when the endpoint is absent.
  */

  window.PAYTRACK_SYNC_ENDPOINT = "";

  const portalState = {
    enabled: false,
    date: new Date().toISOString().slice(0, 10),
    lastRevision: 0,
    submitting: false
  };

  function setPortalStatus(text, kind) {
    const el = document.getElementById("portal-sync-status");
    if (!el) return;
    el.textContent = text;
    el.className = "portal-status " + (kind || "local");
  }

  function portalEmployees() {
    return Array.isArray(window.employees) ? window.employees : [];
  }

  function ensurePortalLog(emp, date) {
    if (typeof getAttendanceLogForDate === 'function') return getAttendanceLogForDate(emp, date, true);
    if (!emp.dailyLogs) emp.dailyLogs = {};
    if (!emp.dailyLogs[date]) emp.dailyLogs[date] = { status: "Present", overtime: 0, regularHours: 8 };
    return emp.dailyLogs[date];
  }

  function renderPortal() {
    if (!portalState.enabled) return;

    const dateInput = document.getElementById("portal-attendance-date");
    if (dateInput) dateInput.value = portalState.date;

    const body = document.getElementById("portal-attendance-table-body");
    if (!body) return;
    body.innerHTML = "";

    portalEmployees().forEach((emp, index) => {
      const log = ensurePortalLog(emp, portalState.date);
      const tr = document.createElement("tr");
      tr.className = "hover:bg-slate-50 transition";

      const tdIndex = document.createElement("td");
      tdIndex.className = "p-4 text-center font-semibold text-slate-500";
      tdIndex.textContent = String(index + 1);

      const tdEmployee = document.createElement("td");
      tdEmployee.className = "p-4";
      const name = document.createElement("div");
      name.className = "font-bold text-slate-900";
      name.textContent = emp.name || "Unnamed employee";
      const role = document.createElement("div");
      role.className = "text-xs text-slate-500";
      role.textContent = emp.role || "Employee";
      tdEmployee.appendChild(name);
      tdEmployee.appendChild(role);

      const tdStatus = document.createElement("td");
      tdStatus.className = "p-4";
      const select = document.createElement("select");
      select.className = "px-3 py-1.5 border border-slate-300 rounded-lg text-sm font-semibold bg-white";
      [
        ["Present", "🟢 Present"],
        ["Vacation", "🔵 Vacation"],
        ["Absent", "🔴 Absent"]
      ].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        option.selected = log.status === value;
        select.appendChild(option);
      });
      select.onchange = function () {
        log.status = this.value;
        if (typeof saveAllData === "function") saveAllData();
        portalMarkDirty();
      };
      tdStatus.appendChild(select);

      const tdOt = document.createElement("td");
      tdOt.className = "p-4";
      const wrap = document.createElement("div");
      wrap.className = "flex items-center gap-2";
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.step = "0.5";
      input.value = String(log.overtime || 0);
      input.className = "w-28 px-3 py-1.5 border border-slate-300 rounded-lg font-bold text-sm text-center";
      input.onchange = function () {
        log.overtime = Math.max(0, parseFloat(this.value) || 0);
        if (typeof saveAllData === "function") saveAllData();
        portalMarkDirty();
      };
      const unit = document.createElement("span");
      unit.className = "text-xs text-slate-500";
      unit.textContent = "hrs";
      wrap.appendChild(input);
      wrap.appendChild(unit);
      tdOt.appendChild(wrap);

      tr.appendChild(tdIndex);
      tr.appendChild(tdEmployee);
      tr.appendChild(tdStatus);
      tr.appendChild(tdOt);
      body.appendChild(tr);
    });

    if (!portalEmployees().length) {
      const tr = document.createElement("tr");
      tr.innerHTML = '<td colspan="4" class="p-8 text-center text-slate-500">No active employees are currently available.</td>';
      body.appendChild(tr);
    }

    if (typeof lucide !== "undefined") lucide.createIcons();
  }

  function portalMarkDirty() {
    const banner = document.getElementById("portal-submit-banner");
    if (banner) {
      banner.className = "bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 text-sm";
      banner.textContent = "Unsaved attendance changes are ready. Submit this day when finished.";
    }
  }

  window.portalChangeDate = function (date) {
    if (!date) return;
    portalState.date = date;
    renderPortal();
    portalLoadSubmittedState();
  };

  function portalLoadSubmittedState() {
    const key = "paytrack_attendance_submitted_" + portalState.date;
    const submitted = localStorage.getItem(key) === "1";
    const banner = document.getElementById("portal-submit-banner");
    if (!banner) return;

    if (submitted) {
      banner.className = "bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-4 text-sm";
      banner.textContent = "✓ This day's attendance has been submitted.";
    }
  }

  window.portalSubmitDay = async function () {
    if (portalState.submitting) return;
    portalState.submitting = true;

    const attendance = portalEmployees().map(emp => {
      const log = ensurePortalLog(emp, portalState.date);
      return {
        employeeId: emp.id,
        employeeName: emp.name,
        status: log.status,
        overtime: Number(log.overtime) || 0
      };
    });

    const payload = {
      action: "submitAttendance",
      app: "PayTrack",
      date: portalState.date,
      attendance,
      employees: portalEmployees(),
      revision: portalState.lastRevision
    };

    try {
      localStorage.setItem("paytrack_attendance_submitted_" + portalState.date, "1");
      localStorage.setItem("paytrack_last_attendance_submission", JSON.stringify(payload));
      if (typeof window.payTrackPublishAttendance === 'function') window.payTrackPublishAttendance(portalState.date);
      setPortalStatus("Saved in this browser", "local");
      const banner = document.getElementById("portal-submit-banner");
      if (banner) {
        banner.className = "bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-4 text-sm";
        banner.textContent = "✓ Attendance saved in this browser for " + portalState.date + ".";
      }
    } catch (err) {
      setPortalStatus("Save error", "error");
      const banner = document.getElementById("portal-submit-banner");
      if (banner) {
        banner.className = "bg-rose-50 border border-rose-200 text-rose-900 rounded-xl p-4 text-sm";
        banner.textContent = "Could not save attendance: " + err.message;
      }
    } finally {
      portalState.submitting = false;
    }
  };

  window.portalSyncNow = async function () {
    setPortalStatus("Browser-only storage", "local");
    renderPortal();
  };

  window.openAttendancePortal = function () {
    try {
      if (typeof switchTab === "function") switchTab("attendance");
    } catch (_) {}

    const attendanceView = document.getElementById("attendance-view");
    if (attendanceView) {
      attendanceView.classList.remove("hidden");
      setTimeout(() => {
        attendanceView.scrollIntoView({behavior:"smooth", block:"start"});
      }, 50);
    }

    try {
      if (typeof renderAttendanceTable === "function") renderAttendanceTable();
    } catch (_) {}

    try {
      if (typeof lucide !== "undefined" && lucide.createIcons) lucide.createIcons();
    } catch (_) {}
  };

  function activatePortal() {
    portalState.enabled = true;
    document.body.classList.add("attendance-portal-mode");

    const today = new Date().toISOString().slice(0, 10);
    portalState.date = today;

    renderPortal();
    portalLoadSubmittedState();

    if (window.PAYTRACK_SYNC_ENDPOINT) {
      portalSyncNow();
    } else {
      setPortalStatus("Browser-only storage", "local");
    }
  }

  window.paytrackActivatePortal = activatePortal;
  window.paytrackDeactivatePortal = function () {
    portalState.enabled = false;
    document.body.classList.remove("attendance-portal-mode");
  };

  // Keep the portal synchronized within the same browser when localStorage changes.
  window.addEventListener("storage", function (event) {
    if (event.key === "paytrack_employees" && portalState.enabled) {
      try {
        window.employees = JSON.parse(event.newValue || "[]");
        renderPortal();
      } catch (_) {}
    }
  });

  // Also use BroadcastChannel when available for same-browser tabs.
  try {
    const channel = new BroadcastChannel("paytrack-attendance-sync");
    channel.onmessage = function (event) {
      if (!portalState.enabled || !event.data) return;
      if (event.data.type === "employeesUpdated" && Array.isArray(event.data.employees)) {
        window.employees = event.data.employees;
        renderPortal();
      }
    };
    window.PAYTRACK_ATTENDANCE_CHANNEL = channel;
  } catch (_) {}

  const originalSaveAllData = window.saveAllData;
  if (typeof originalSaveAllData === "function") {
    window.saveAllData = function () {
      const result = originalSaveAllData.apply(this, arguments);
      try {
        if (window.PAYTRACK_ATTENDANCE_CHANNEL) {
          window.PAYTRACK_ATTENDANCE_CHANNEL.postMessage({
            type: "employeesUpdated",
            employees: window.employees
          });
        }
      } catch (_) {}
      return result;
    };
  }

  // Portal runs locally in this browser; no sign-in or remote server is required.
})();


(function(){
  "use strict";

  function columnLabel(col){ return String(col && col.title || "Column"); }
  function safeId(v){ return String(v || "").replace(/[^a-zA-Z0-9_-]/g,"_"); }

  window.paytrackSaveColumns = function(){
    try{ if(typeof syncActivePaytrackTable === "function") syncActivePaytrackTable(); }catch(_){}
    try{ if(typeof saveAllData === "function") saveAllData({silent:true}); }catch(_){}
  };

  window.paytrackMoveColumn = function(id, direction){
    if(!Array.isArray(columns)) return;
    const idx = columns.findIndex(c => c.id === id);
    if(idx < 0) return;
    const col = columns[idx];

    // Structural columns remain fixed.
    if(col.id === "index" || col.id === "actions") return;

    const movable = columns.filter(c => c.id !== "index" && c.id !== "actions");
    const pos = movable.findIndex(c => c.id === id);
    if(pos < 0) return;

    const nextPos = pos + direction;
    if(nextPos < 0 || nextPos >= movable.length) return;

    const other = movable[nextPos];
    const a = columns.indexOf(col);
    const b = columns.indexOf(other);
    columns[a] = other;
    columns[b] = col;

    // Keep Delete Employee permanently at the far right.
    const action = columns.find(c => c.id === "actions");
    columns = columns.filter(c => c.id !== "actions");
    columns.push(action);

    window.paytrackSaveColumns();
    renderColumnsList();
    render();
  };

  window.paytrackDuplicateColumn = function(id){
    const col = columns.find(c => c.id === id);
    if(!col) return;

    const newId = "col_" + Math.random().toString(36).slice(2,9);
    const copy = JSON.parse(JSON.stringify(col));
    copy.id = newId;
    copy.title = columnLabel(col) + " Copy";
    copy.isBuiltIn = false;
    if(copy.type === "formula" && !copy.formula) copy.formula = "0";
    if(!copy.type) copy.type = "text";

    const idx = columns.findIndex(c => c.id === id);
    columns.splice(idx + 1, 0, copy);

    // Keep actions last.
    const action = columns.find(c => c.id === "actions");
    columns = columns.filter(c => c.id !== "actions");
    columns.push(action);

    window.paytrackSaveColumns();
    renderColumnsList();
    render();
    showToast(`Column "${copy.title}" created.`, "success");
  };

  window.paytrackSetColumnType = function(id, type){
    const col = columns.find(c => c.id === id);
    if(!col) return;

    if(col.id === "index" || col.id === "actions"){
      showToast("The index and Delete Employee columns stay structural.", "error");
      renderColumnsList();
      return;
    }

    col.mode = type === "formula" ? "formula" : (type === "manual" ? "manual" : "native");
    if(col.mode === "formula" && !String(col.formula || "").trim()){
      col.formula = "0";
    }

    window.paytrackSaveColumns();
    renderColumnsList();
    render();
  };

  window.paytrackUpdateFormula = function(id, formula){
    const col = columns.find(c => c.id === id);
    if(!col || (col.mode || (col.type === "formula" ? "formula" : "native")) !== "formula") return;

    const clean = String(formula || "").trim();
    if(!clean){
      showToast("Formula cannot be empty.", "error");
      renderColumnsList();
      return;
    }

    col.formula = clean;
    window.paytrackSaveColumns();
    render();
  };

  window.paytrackSetAlign = function(id, align){
    const col = columns.find(c => c.id === id);
    if(!col) return;
    col.align = align === "center" ? "center" : "start";
    window.paytrackSaveColumns();
    render();
  };

  window.updateColumnTitle = function(id, newTitle){
    const col = columns.find(c => c.id === id);
    if(!col) return;

    const clean = String(newTitle || "").trim();
    if(!clean){
      showToast("Column name cannot be empty.", "error");
      renderColumnsList();
      return;
    }

    col.title = clean;
    window.paytrackSaveColumns();
    renderColumnsList();
    render();
  };

  window.toggleColumnVisibility = function(id){
    const col = columns.find(c => c.id === id);
    if(!col) return;
    col.visible = !col.visible;
    window.paytrackSaveColumns();
    renderColumnsList();
    render();
  };

  window.deleteColumn = function(id){
    const col = columns.find(c => c.id === id);
    if(!col) return;

    if(col.id === "index" || col.id === "actions"){
      showToast("The index and Delete Employee columns are required.", "error");
      return;
    }

    if(!confirm(`Delete the column "${columnLabel(col)}"?`)) return;

    columns = columns.filter(c => c.id !== id);
    window.paytrackSaveColumns();
    renderColumnsList();
    render();
    showToast(`Column "${columnLabel(col)}" deleted.`, "success");
  };

  window.renderColumnsList = function(){
    const container = document.getElementById("columns-list");
    if(!container || !Array.isArray(columns)) return;

    container.innerHTML = "";

    columns.forEach((col, idx) => {
      const structural = col.id === "index" || col.id === "actions";
      const builtIn = !!col.isBuiltIn;
      const currentMode = col.mode || (col.type === "formula" ? "formula" : "native");

      const wrap = document.createElement("div");
      wrap.className = "p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3";

      const top = document.createElement("div");
      top.className = "flex items-center gap-2";

      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = col.visible !== false;
      check.className = "w-4 h-4 accent-blue-600";
      check.title = "Show / hide column";
      check.onchange = () => toggleColumnVisibility(col.id);
      top.appendChild(check);

      const title = document.createElement("input");
      title.type = "text";
      title.value = columnLabel(col);
      title.className = "flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-sm font-semibold focus:ring-2 focus:ring-blue-500 focus:outline-none";
      title.title = builtIn ? "Edit main column name" : "Edit optional column name";
      title.onchange = e => updateColumnTitle(col.id, e.target.value);
      top.appendChild(title);

      const type = document.createElement("select");
      type.className = "bg-white border border-slate-300 rounded-lg px-2 py-2 text-xs font-semibold";
      type.innerHTML = `<option value="native" ${currentMode === "native" ? "selected" : ""}>Native</option>
        <option value="manual" ${currentMode === "manual" ? "selected" : ""}>Manual</option>
        <option value="formula" ${currentMode === "formula" ? "selected" : ""}>Formula</option>`;
      if(structural) type.disabled = true;
      type.onchange = e => paytrackSetColumnType(col.id, e.target.value);
      top.appendChild(type);

      const align = document.createElement("select");
      align.className = "bg-white border border-slate-300 rounded-lg px-2 py-2 text-xs";
      align.innerHTML = `<option value="start" ${(col.align || "start") === "start" ? "selected" : ""}>Left</option>
                        <option value="center" ${col.align === "center" ? "selected" : ""}>Center</option>`;
      align.onchange = e => paytrackSetAlign(col.id, e.target.value);
      top.appendChild(align);

      wrap.appendChild(top);

      if(currentMode === "formula"){
        const formulaRow = document.createElement("div");
        formulaRow.className = "space-y-1";

        const label = document.createElement("div");
        label.className = "text-[10px] uppercase tracking-wider font-bold text-slate-500";
        label.textContent = "Formula";
        formulaRow.appendChild(label);

        const input = document.createElement("input");
        input.type = "text";
        input.value = String(col.formula || "");
        input.placeholder = "[hours] * [rate]";
        input.className = "w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-none";
        input.onchange = e => paytrackUpdateFormula(col.id, e.target.value);
        formulaRow.appendChild(input);

        wrap.appendChild(formulaRow);

        const vars = document.createElement("div");
        vars.className = "flex flex-wrap gap-1 paytrack-formula-variables";
        vars.setAttribute("data-paytrack-formula-variables","true");
        const formulaVariables = typeof window.paytrackGetFormulaVariables === 'function'
          ? window.paytrackGetFormulaVariables().map(v => v.name)
          : ["[hours]","[rate]","[overtimeRate]","[overtimeHours]","[overtimePay]","[meals]","[mealDays]","[maxAllowance]","[absentDays]","[vacationDays]","[dayOfVac]","[officialVacationPresentDays]","[regularityBonus]","[vacationBonus]","[grossPay]","[tax]","[netPay]"];
        formulaVariables.forEach(v=>{
          const b=document.createElement("button");
          b.type="button";
          b.textContent=v;
          b.className="px-1.5 py-1 rounded bg-slate-200 hover:bg-slate-300 text-[10px] font-mono";
          b.onclick=()=>{
            input.focus();
            const s=input.selectionStart ?? input.value.length;
            input.value=input.value.slice(0,s)+v+input.value.slice(input.selectionEnd ?? s);
            paytrackUpdateFormula(col.id,input.value);
          };
          vars.appendChild(b);
        });
        wrap.appendChild(vars);
      }

      const controls = document.createElement("div");
      controls.className = "flex items-center justify-between gap-2";

      const status = document.createElement("span");
      status.className = "text-[10px] font-semibold text-slate-500";
      status.textContent = structural ? "Structural column" : (builtIn ? "Main column — fully editable" : "Optional column — fully editable");
      controls.appendChild(status);

      const buttons = document.createElement("div");
      buttons.className = "flex items-center gap-1";

      const up=document.createElement("button");
      up.type="button";
      up.textContent="↑";
      up.title="Move column left";
      up.className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-sm";
      up.disabled=structural;
      up.onclick=()=>paytrackMoveColumn(col.id,-1);
      buttons.appendChild(up);

      const down=document.createElement("button");
      down.type="button";
      down.textContent="↓";
      down.title="Move column right";
      down.className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-sm";
      down.disabled=structural;
      down.onclick=()=>paytrackMoveColumn(col.id,1);
      buttons.appendChild(down);

      if(!structural){
        const dup=document.createElement("button");
        dup.type="button";
        dup.textContent="Duplicate";
        dup.title="Duplicate column";
        dup.className="px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[10px] font-semibold";
        dup.onclick=()=>paytrackDuplicateColumn(col.id);
        buttons.appendChild(dup);
      }

      if(!structural){
        const del=document.createElement("button");
        del.type="button";
        del.textContent="Delete";
        del.title=builtIn ? "Delete main column" : "Delete optional column";
        del.className="px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[10px] font-semibold";
        del.onclick=()=>deleteColumn(col.id);
        buttons.appendChild(del);
      }

      controls.appendChild(buttons);
      wrap.appendChild(controls);
      container.appendChild(wrap);
    });

    try{lucide.createIcons();}catch(_){}
  };

  // Convert existing add-column title text so the UI communicates that this
  // editor covers both main and optional columns.
  document.addEventListener("DOMContentLoaded", function(){
    const h = document.querySelector('#columns-modal [data-i18n="activeColsHeader"]');
    if(h) h.textContent = "All Payroll Columns — Main & Optional";
    const sub = document.querySelector('#columns-modal [data-i18n="modalColSubtitle"]');
    if(sub) sub.textContent = "Edit names, visibility, order, alignment, and optional formulas.";
    setTimeout(()=>{ try{renderColumnsList();}catch(_){} }, 150);
  });
})();


(function(){
  "use strict";
  document.addEventListener("dblclick", function(e){
    const th=e.target.closest("#payroll-table-header th");
    if(!th) return;
    const headers=[...document.querySelectorAll("#payroll-table-header th")];
    const idx=headers.indexOf(th);
    if(idx<0 || !Array.isArray(columns)) return;

    const visible=columns.filter(c=>c.visible && c.id!=="actions");
    const col=visible[idx];
    if(!col) return;

    const next=prompt("Edit column name:", col.title || "");
    if(next===null) return;
    const clean=next.trim();
    if(!clean) return;

    col.title=clean;
    try{if(typeof saveAllData==="function")saveAllData({silent:true});}catch(_){}
    try{renderColumnsList();render();}catch(_){}
  }, false);
})();


(function(){
"use strict";

window.paytrackGetFormulaVariables=function(){
  const out=[],seen=new Set();
  const add=(name,label)=>{
    name=String(name||"").trim();
    if(name&&!seen.has(name)){seen.add(name);out.push({name,label:label||name});}
  };
  [
    ["[hours]","Hours"],["[rate]","Hourly Rate"],["[overtimeRate]","Overtime Hourly Rate"],["[overtimeHours]","Overtime Hours"],
    ["[fridayOvertimeHours]","Friday Overtime Hours"],["[officialVacationHours]","Official Vacation Hours"],
    ["[mealDays]","Meal-eligible Days"],["[vacationDays]","Vacation Days"],["[dayOfVac]","Days of Vac (remaining)"],["[absentDays]","Absent Days"],
    ["[overtimePay]","Overtime Pay"],["[maxAllowance]","Max Allowance"],["[grossPay]","Gross Pay"],
    ["[tax]","Tax"],["[netPay]","Net Pay"]
  ].forEach(x=>add(x[0],x[1]));

  if(Array.isArray(window.columns)){
    window.columns.forEach(col=>{
      if(!col||col.id==="index"||col.id==="actions")return;
      const id=String(col.id||"").trim(), title=String(col.title||id).trim();
      if(id)add("["+id+"]",title);
      if(title){
        // The visible title itself is a valid formula variable, so Arabic and
        // other Unicode titles work directly: [بدل السكن], [حافز], [الضريبة].
        add("["+title+"]",title);
        // Also keep the compact Latin/ASCII alias for existing formulas.
        const normalized=title.toLowerCase()
          .replace(/[^a-z0-9]+(.)/g,(_,c)=>c.toUpperCase())
          .replace(/[^a-zA-Z0-9]/g,"");
        if(normalized)add("["+normalized+"]",title);
      }
    });
  }
  window.PAYTRACK_FORMULA_VARIABLES=out.map(x=>x.name);
  return out;
};

window.paytrackRefreshFormulaVariables=function(){
  const vars=window.paytrackGetFormulaVariables();
  document.querySelectorAll(".paytrack-formula-variables,[data-paytrack-formula-variables]")
    .forEach(container=>{
      container.innerHTML="";
      vars.forEach(v=>{
        const b=document.createElement("button");
        b.type="button"; b.textContent=v.name; b.title="Insert "+v.label;
        b.className="px-1.5 py-1 rounded bg-slate-200 hover:bg-slate-300 text-[10px] font-mono";
        b.onclick=function(){
          const input=container.parentElement?.querySelector('input[data-paytrack-formula-input],input[type="text"]');
          if(!input)return;
          const s=input.selectionStart??input.value.length,e=input.selectionEnd??s;
          input.focus();
          input.value=input.value.slice(0,s)+v.name+input.value.slice(e);
          input.dispatchEvent(new Event("change",{bubbles:true}));
        };
        container.appendChild(b);
      });
    });
};

document.addEventListener("DOMContentLoaded",function(){
  setTimeout(window.paytrackRefreshFormulaVariables,100);
});

["paytrackAddTable","paytrackDuplicateColumn","updateColumnTitle","toggleColumnVisibility",
 "deleteColumn","paytrackMoveColumn","paytrackSetColumnType","paytrackUpdateFormula"]
.forEach(name=>{
  const wait=setInterval(()=>{
    const fn=window[name];
    if(typeof fn!=="function")return;
    clearInterval(wait);
    if(fn.__formulaRefreshWrapped)return;
    const wrapped=function(){
      const result=fn.apply(this,arguments);
      setTimeout(window.paytrackRefreshFormulaVariables,0);
      return result;
    };
    wrapped.__formulaRefreshWrapped=true;
    window[name]=wrapped;
  },50);
});

})();


(function(){
  "use strict";
  // Performance fix: Manage Columns used to rebuild the entire payroll table,
  // recreate all Lucide icons, write large state blobs, and publish shared state
  // on every single control change. This coalesces those operations instead.
  let renderFrame = 0;
  let saveTimer = 0;
  let publishTimer = 0;

  function fastRenderPayroll(){
    if(renderFrame) return;
    renderFrame = requestAnimationFrame(function(){
      renderFrame = 0;
      try { if(typeof renderPayrollTable === 'function') renderPayrollTable(); } catch(_){}
      try { if(typeof updateStatistics === 'function') updateStatistics(); } catch(_){}
    });
  }

  function fastSaveColumns(){
    try{
      if(typeof syncActivePaytrackTable === 'function') syncActivePaytrackTable();
      localStorage.setItem('paytrack_tables_v1', JSON.stringify(paytrackTables));
      localStorage.setItem('paytrack_active_table_v1', activePaytrackTableId);
      localStorage.setItem('paytrack_columns', JSON.stringify(columns));
    }catch(_){}
    clearTimeout(publishTimer);
    publishTimer=setTimeout(function(){
      try{ if(typeof window.payTrackPublishState === 'function') window.payTrackPublishState(); }catch(_){}
    },180);
  }

  function refreshFormulaButtonsFast(){
    try{ if(typeof window.paytrackRefreshFormulaVariables === 'function') window.paytrackRefreshFormulaVariables(); }catch(_){}
  }

  window.paytrackSaveColumns = fastSaveColumns;

  window.paytrackMoveColumn = function(id,direction){
    if(!Array.isArray(columns)) return;
    const col=columns.find(c=>c.id===id);
    if(!col || id==='index' || id==='actions') return;
    const movable=columns.filter(c=>c.id!=='index' && c.id!=='actions');
    const pos=movable.findIndex(c=>c.id===id);
    const next=pos+Number(direction||0);
    if(pos<0 || next<0 || next>=movable.length) return;
    const other=movable[next];
    const a=columns.indexOf(col), b=columns.indexOf(other);
    [columns[a],columns[b]]=[columns[b],columns[a]];
    const action=columns.find(c=>c.id==='actions');
    columns=columns.filter(c=>c.id!=='actions');
    if(action) columns.push(action);
    fastSaveColumns();
    renderColumnsList();
    refreshFormulaButtonsFast();
    fastRenderPayroll();
  };

  window.paytrackDuplicateColumn = function(id){
    const col=columns.find(c=>c.id===id);
    if(!col || id==='index' || id==='actions') return;
    const copy=JSON.parse(JSON.stringify(col));
    copy.id='col_'+Math.random().toString(36).slice(2,9);
    copy.title=String(col.title||'Column')+' Copy';
    copy.isBuiltIn=false;
    if((copy.mode==='formula' || copy.type==='formula') && !copy.formula) copy.formula='0';
    const idx=columns.findIndex(c=>c.id===id);
    columns.splice(idx+1,0,copy);
    const action=columns.find(c=>c.id==='actions');
    columns=columns.filter(c=>c.id!=='actions');
    if(action) columns.push(action);
    fastSaveColumns();
    renderColumnsList();
    refreshFormulaButtonsFast();
    fastRenderPayroll();
    try{showToast(`Column "${copy.title}" created.`,'success');}catch(_){}
  };

  window.paytrackSetColumnType = function(id,type){
    const col=columns.find(c=>c.id===id);
    if(!col || id==='index' || id==='actions') return;
    col.mode=type==='formula'?'formula':(type==='manual'?'manual':'native');
    if(col.mode==='formula' && !String(col.formula||'').trim()) col.formula='0';
    fastSaveColumns();
    renderColumnsList();
    refreshFormulaButtonsFast();
    fastRenderPayroll();
  };

  window.paytrackUpdateFormula = function(id,formula){
    const col=columns.find(c=>c.id===id);
    if(!col) return;
    const clean=String(formula||'').trim();
    if(!clean){ try{showToast('Formula cannot be empty.','error');}catch(_){} return; }
    col.formula=clean;
    fastSaveColumns();
    // Formula changes only need the payroll table refreshed; rebuilding the
    // whole Manage Columns modal here was the main source of visible lag.
    fastRenderPayroll();
  };

  window.paytrackSetAlign = function(id,align){
    const col=columns.find(c=>c.id===id);
    if(!col) return;
    col.align=align==='center'?'center':'start';
    fastSaveColumns();
    fastRenderPayroll();
  };

  window.updateColumnTitle = function(id,newTitle){
    const col=columns.find(c=>c.id===id);
    if(!col) return;
    const clean=String(newTitle||'').trim();
    if(!clean){ try{showToast('Column name cannot be empty.','error');}catch(_){} return; }
    col.title=clean;
    fastSaveColumns();
    renderColumnsList();
    refreshFormulaButtonsFast();
    fastRenderPayroll();
  };

  window.toggleColumnVisibility = function(id){
    const col=columns.find(c=>c.id===id);
    if(!col) return;
    col.visible=col.visible===false;
    fastSaveColumns();
    renderColumnsList();
    fastRenderPayroll();
  };

  window.deleteColumn = function(id){
    const col=columns.find(c=>c.id===id);
    if(!col) return;
    if(id==='index' || id==='actions'){
      try{showToast('The index and Delete Employee columns are required.','error');}catch(_){}
      return;
    }
    if(!confirm(`Delete the column "${String(col.title||'Column')}"?`)) return;
    columns=columns.filter(c=>c.id!==id);
    fastSaveColumns();
    renderColumnsList();
    refreshFormulaButtonsFast();
    fastRenderPayroll();
    try{showToast(`Column "${String(col.title||'Column')}" deleted.`,'success');}catch(_){}
  };

  window.renderColumnsList = function(){
    const container=document.getElementById('columns-list');
    if(!container || !Array.isArray(columns)) return;
    const frag=document.createDocumentFragment();

    columns.forEach(function(col){
      const structural=col.id==='index'||col.id==='actions';
      const builtIn=!!col.isBuiltIn;
      const currentMode=col.mode || (col.type==='formula'?'formula':'native');
      const wrap=document.createElement('div');
      wrap.className='p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3';

      const top=document.createElement('div'); top.className='flex items-center gap-2';
      const check=document.createElement('input'); check.type='checkbox'; check.checked=col.visible!==false; check.className='w-4 h-4 accent-blue-600'; check.title='Show / hide column';
      check.onchange=function(){toggleColumnVisibility(col.id)}; top.appendChild(check);

      const title=document.createElement('input'); title.type='text'; title.value=String(col.title||'Column'); title.className='flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-sm font-semibold focus:ring-2 focus:ring-blue-500 focus:outline-none';
      title.onchange=function(e){updateColumnTitle(col.id,e.target.value)}; top.appendChild(title);

      const type=document.createElement('select'); type.className='bg-white border border-slate-300 rounded-lg px-2 py-2 text-xs font-semibold';
      [['native','Native'],['manual','Manual'],['formula','Formula']].forEach(function(x){const o=document.createElement('option');o.value=x[0];o.textContent=x[1];o.selected=currentMode===x[0];type.appendChild(o)});
      type.disabled=structural; type.onchange=function(e){paytrackSetColumnType(col.id,e.target.value)}; top.appendChild(type);

      const align=document.createElement('select'); align.className='bg-white border border-slate-300 rounded-lg px-2 py-2 text-xs';
      [['start','Left'],['center','Center']].forEach(function(x){const o=document.createElement('option');o.value=x[0];o.textContent=x[1];o.selected=(col.align||'start')===x[0];align.appendChild(o)});
      align.onchange=function(e){paytrackSetAlign(col.id,e.target.value)}; top.appendChild(align);
      wrap.appendChild(top);

      if(currentMode==='formula'){
        const row=document.createElement('div'); row.className='space-y-1';
        const lab=document.createElement('div'); lab.className='text-[10px] uppercase tracking-wider font-bold text-slate-500'; lab.textContent='Formula'; row.appendChild(lab);
        const input=document.createElement('input'); input.type='text'; input.value=String(col.formula||''); input.placeholder='[hours] * [rate]'; input.className='w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-none';
        input.onchange=function(e){paytrackUpdateFormula(col.id,e.target.value)}; row.appendChild(input); wrap.appendChild(row);
        const vars=document.createElement('div'); vars.className='flex flex-wrap gap-1 paytrack-formula-variables'; vars.dataset.paytrackFormulaVariables='true';
        let list=[]; try{list=typeof window.paytrackGetFormulaVariables==='function'?window.paytrackGetFormulaVariables().map(v=>v.name):[]}catch(_){}
        list.forEach(function(v){const b=document.createElement('button');b.type='button';b.textContent=v;b.className='px-1.5 py-1 rounded bg-slate-200 hover:bg-slate-300 text-[10px] font-mono';b.onclick=function(){input.focus();const s=input.selectionStart??input.value.length,e=input.selectionEnd??s;input.value=input.value.slice(0,s)+v+input.value.slice(e);};vars.appendChild(b)});
        wrap.appendChild(vars);
      }

      const controls=document.createElement('div'); controls.className='flex items-center justify-between gap-2';
      const status=document.createElement('span'); status.className='text-[10px] font-semibold text-slate-500'; status.textContent=structural?'Structural column':(builtIn?'Main column — fully editable':'Optional column — fully editable'); controls.appendChild(status);
      const buttons=document.createElement('div'); buttons.className='flex items-center gap-1';
      function addBtn(text,disabled,handler,cls){const b=document.createElement('button');b.type='button';b.textContent=text;b.disabled=!!disabled;b.className=cls; b.onclick=handler;buttons.appendChild(b)}
      addBtn('↑',structural,()=>paytrackMoveColumn(col.id,-1),'px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-sm');
      addBtn('↓',structural,()=>paytrackMoveColumn(col.id,1),'px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-sm');
      if(!structural) addBtn('Duplicate',false,()=>paytrackDuplicateColumn(col.id),'px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[10px] font-semibold');
      if(!structural) addBtn('Delete',false,()=>deleteColumn(col.id),'px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[10px] font-semibold');
      controls.appendChild(buttons); wrap.appendChild(controls); frag.appendChild(wrap);
    });
    container.replaceChildren(frag);
  };

  // Do not use interval-based function wrapping for column controls.
  // The final implementations above are already optimized and need no polling.
})();


(function () {
  const KEY = 'paytrack-dark-mode';
  function applyDarkMode(enabled) {
    document.body.classList.toggle('dark-mode', !!enabled);
    const button = document.getElementById('dark-mode-toggle');
    const label = document.getElementById('dark-mode-label');
    const icon = document.getElementById('dark-mode-icon');
    if (button) button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (label) label.textContent = enabled ? 'Light mode' : 'Dark mode';
    const hl = document.getElementById('home-dark-mode-label'); if (hl) hl.textContent = enabled ? 'Light mode' : 'Dark mode';
    const hi = document.getElementById('home-dark-mode-icon'); if (hi) hi.setAttribute('data-lucide', enabled ? 'sun' : 'moon');
    if (icon) icon.setAttribute('data-lucide', enabled ? 'sun' : 'moon');
    try { if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons(); } catch (_) {}
  }
  window.togglePayTrackDarkMode = function () {
    const enabled = !document.body.classList.contains('dark-mode');
    applyDarkMode(enabled);
    try { localStorage.setItem(KEY, enabled ? '1' : '0'); } catch (_) {}
  };
  document.addEventListener('DOMContentLoaded', function () {
    let enabled = false;
    try { enabled = localStorage.getItem(KEY) === '1'; } catch (_) {}
    applyDarkMode(enabled);
  });
})();


(function () {
  const KEY = 'paytrack-accent-color';
  const PRESETS = ['#315cf5','#7c3aed','#db2777','#dc2626','#ea580c','#d97706','#16a34a','#0d9488','#0891b2','#0f766e','#475569','#111827'];
  const root = document.documentElement;
  const VARS = ['ac','ac-rgb','ac-2','ac-dark','ac-deep','ac-tint','ac-tint-2','ac-line','ac-text','ac-text-strong','ac-text-dark','ac-on','ac-on-banner','ac-on-banner-soft',
                'ac-canvas','ac-side-1','ac-side-2','ac-dk-bg','ac-dk-bar','ac-dk-side-1','ac-dk-side-2','ac-dk-card','ac-dk-line','ac-dk-head','ac-dk-hover'];

  function hexToRgb(h) { h = h.replace('#',''); return [0,2,4].map(i => parseInt(h.substr(i,2),16)); }
  function rgbToHsl(r,g,b) {
    r/=255; g/=255; b/=255; const mx=Math.max(r,g,b), mn=Math.min(r,g,b); let h=0, s=0; const l=(mx+mn)/2;
    if (mx!==mn) { const d=mx-mn; s = l>.5 ? d/(2-mx-mn) : d/(mx+mn);
      h = mx===r ? (g-b)/d + (g<b?6:0) : mx===g ? (b-r)/d + 2 : (r-g)/d + 4; h*=60; }
    return [h, s*100, l*100];
  }
  function hsl(h,s,l) { return 'hsl(' + Math.round(h) + ' ' + Math.round(Math.max(0,Math.min(100,s))) + '% ' + Math.round(Math.max(0,Math.min(100,l))) + '%)'; }
  function lum(r,g,b) { const f = v => { v/=255; return v<=.03928 ? v/12.92 : Math.pow((v+.055)/1.055,2.4); }; return .2126*f(r)+.7152*f(g)+.0722*f(b); }
  function hslToRgb(h,s,l) { s/=100; l/=100; const k=n=>(n+h/30)%12, a=s*Math.min(l,1-l), f=n=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1))); return [f(0),f(8),f(4)].map(v=>Math.round(v*255)); }
  function contrast(l1,l2) { const a=Math.max(l1,l2), b=Math.min(l1,l2); return (a+.05)/(b+.05); }
  // Darken (or lighten) until the color reads on the given background.
  function readable(h,s,l,bgLum,dir) { let x=l; for (let i=0;i<40;i++) { const c=hslToRgb(h,s,x); if (contrast(lum(...c),bgLum) >= 4.5) break; x += dir*2; } return hsl(h,s,x); }

  function apply(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex || '')) { reset(true); return; }
    const [r,g,b] = hexToRgb(hex), [h,s0,l] = rgbToHsl(r,g,b);
    const s = Math.max(s0, 12), set = (k,v) => root.style.setProperty('--' + k, v);
    const on = lum(r,g,b) > .42 ? '#0f172a' : '#ffffff';
    set('ac', hex); set('ac-rgb', r+','+g+','+b);
    set('ac-2', hsl(h, s, Math.min(l+9, 92))); set('ac-dark', hsl(h, s, Math.max(l-10, 6))); set('ac-deep', hsl(h, s, Math.max(l*.45, 8)));
    set('ac-tint', hsl(h, Math.min(s,90), 96)); set('ac-tint-2', hsl(h, Math.min(s,90), 90)); set('ac-line', hsl(h, Math.min(s,80), 82));
    set('ac-text', readable(h, s, Math.min(l,48), 1, -1)); set('ac-text-strong', readable(h, s, Math.min(l,34), 1, -1));
    set('ac-text-dark', readable(h, Math.min(s,95), Math.max(l,62), .015, 1));
    set('ac-on', on);
    const bannerLight = lum(r,g,b) > .55;                       // banner sits on the colour itself
    set('ac-on-banner', bannerLight ? '#0f172a' : '#ffffff'); set('ac-on-banner-soft', bannerLight ? 'rgba(15,23,42,.75)' : 'rgba(255,255,255,.8)');
    set('ac-canvas', hsl(h, Math.min(s,45), 96)); set('ac-side-1', hsl(h, Math.min(s,50), 10)); set('ac-side-2', hsl(h, Math.min(s,50), 15));
    set('ac-dk-bg', hsl(h, Math.min(s,40), 7)); set('ac-dk-bar', hsl(h, Math.min(s,38), 10)); set('ac-dk-side-1', hsl(h, Math.min(s,45), 5)); set('ac-dk-side-2', hsl(h, Math.min(s,45), 9));
    set('ac-dk-card', hsl(h, Math.min(s,32), 13)); set('ac-dk-line', hsl(h, Math.min(s,28), 22)); set('ac-dk-head', hsl(h, Math.min(s,30), 17)); set('ac-dk-hover', hsl(h, Math.min(s,30), 20));
    // very light colours: the sidebar/banner stay readable because their text colour is chosen above
    root.classList.add('has-accent');
    document.querySelectorAll('.pt-accent-btn').forEach(b2 => b2.classList.add('is-set'));
    sync(hex);
  }
  function reset(silent) {
    VARS.forEach(k => root.style.removeProperty('--' + k));
    root.classList.remove('has-accent');
    document.querySelectorAll('.pt-accent-btn').forEach(b => b.classList.remove('is-set'));
    if (!silent) { try { localStorage.removeItem(KEY); } catch (_) {} }
    sync('#315cf5', true);
  }

  let pop;
  function sync(hex, isDefault) {
    if (!pop) return;
    const c = pop.querySelector('input[type=color]'), t = pop.querySelector('input[type=text]');
    if (c) c.value = hex.toLowerCase(); if (t && document.activeElement !== t) t.value = hex.toUpperCase();
    pop.querySelectorAll('.pt-sw').forEach(sw => sw.classList.toggle('sel', !isDefault && sw.dataset.c.toLowerCase() === hex.toLowerCase()));
  }
  function choose(hex) { apply(hex); try { localStorage.setItem(KEY, hex.toLowerCase()); } catch (_) {} }

  function build() {
    if (pop) return pop;
    pop = document.createElement('div'); pop.id = 'pt-accent-pop'; pop.setAttribute('role','dialog'); pop.setAttribute('aria-label','Theme color');
    pop.innerHTML = '<h4>Theme color</h4><div class="pt-sw-grid">' + PRESETS.map(c => '<button type="button" class="pt-sw" data-c="' + c + '" style="background:' + c + '" title="' + c + '" aria-label="' + c + '"></button>').join('') + '</div>' +
      '<p class="pt-hint">Pick any color — buttons, menus, cards and backgrounds all follow it.</p>' +
      '<div class="pt-row"><input type="color" value="#315cf5" aria-label="Pick any color"><input type="text" maxlength="7" value="#315CF5" spellcheck="false" aria-label="Hex color"></div>' +
      '<button type="button" class="pt-reset">Reset to default</button>';
    document.body.appendChild(pop);
    pop.addEventListener('click', e => { const sw = e.target.closest('.pt-sw'); if (sw) choose(sw.dataset.c); if (e.target.closest('.pt-reset')) reset(); });
    pop.querySelector('input[type=color]').addEventListener('input', e => choose(e.target.value));
    const t = pop.querySelector('input[type=text]');
    t.addEventListener('input', () => { let v = t.value.trim(); if (v[0] !== '#') v = '#' + v; if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v.slice(1).split('').map(x => x + x).join(''); if (/^#[0-9a-f]{6}$/i.test(v)) choose(v); });
    document.addEventListener('mousedown', e => { if (pop.classList.contains('open') && !pop.contains(e.target) && !e.target.closest('.pt-accent-btn')) pop.classList.remove('open'); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') pop.classList.remove('open'); });
    window.addEventListener('resize', () => pop.classList.remove('open'));
    return pop;
  }
  window.togglePayTrackAccentMenu = function (btn) {
    const p = build();
    if (p.classList.contains('open')) { p.classList.remove('open'); return; }
    const r = btn.getBoundingClientRect(), w = 248, pad = 8;
    p.style.left = Math.max(pad, Math.min(r.left, window.innerWidth - w - pad)) + 'px';
    p.style.top = Math.min(r.bottom + 8, Math.max(pad, window.innerHeight - 320)) + 'px';
    p.classList.add('open');
    let cur = null; try { cur = localStorage.getItem(KEY); } catch (_) {}
    sync(cur || '#315cf5', !cur);
  };

  let saved = null; try { saved = localStorage.getItem(KEY); } catch (_) {}
  if (saved) apply(saved);                     // applied immediately so there is no colour flash
  document.addEventListener('DOMContentLoaded', () => { if (saved) document.querySelectorAll('.pt-accent-btn').forEach(b => b.classList.add('is-set')); });
})();


(function () {
  const VIEWS = { 'home-view':'home', 'staff-view':'staff', 'bill-view':'bill', 'payroll-view':'payroll', 'weaver-production-view':'weaver-production',
                  'attendance-view':'attendance', 'column-reasons-view':'column-reasons' };
  const NAV_FOR = { home:'home', 'weaver-production':'home', payroll:'payroll', 'column-reasons':'payroll', attendance:'attendance', staff:'staff', bill:'bill' };

  /* ---- 1. page change: fade in, back to top, remember which tab is open ---- */
  const orig = window.switchTab;
  if (typeof orig === 'function') {
    window.switchTab = function () {
      const r = orig.apply(this, arguments);
      try {
        let active = null;
        Object.keys(VIEWS).forEach(id => { const el = document.getElementById(id); if (el && !el.classList.contains('hidden')) active = VIEWS[id], el.classList.remove('pt-enter'), void el.offsetWidth, el.classList.add('pt-enter'); });
        document.body.dataset.ptTab = active || '';
        const main = document.querySelector('main'); if (main) main.scrollTop = 0;
        document.querySelectorAll('#pt-bottom-nav button').forEach(b => b.classList.toggle('on', b.dataset.t === NAV_FOR[active]));
      } catch (_) {}
      return r;
    };
  }

  /* ---- 2. phone navigation bar ---- */
  const ICON = {
    home:'<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    payroll:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
    attendance:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18M9 16l2 2 4-4"/>',
    staff:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14c2.2.7 3.5 2.6 3.5 5"/>',
    bill:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'
  };
  const LABEL = { home:'Home', payroll:'Payroll', attendance:'Attendance', staff:'Employees', bill:'Bills' };
  const nav = document.createElement('nav'); nav.id = 'pt-bottom-nav'; nav.setAttribute('aria-label', 'Main navigation');
  nav.innerHTML = Object.keys(ICON).map(k => '<button type="button" data-t="' + k + '" aria-label="' + LABEL[k] + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[k] + '</svg><span>' + LABEL[k] + '</span></button>').join('');
  nav.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.t === 'attendance') { const n = document.getElementById('nav-attendance'); if (n) { n.click(); return; } }
    switchTab(b.dataset.t);
  });
  document.body.appendChild(nav);

  /* ---- 3. friendly empty states ---- */
  const EMPTY = [
    { body:'payroll-table-body',    title:'No employees yet',          text:'Add your first employee and the payroll table will fill in automatically.' },
    { body:'attendance-table-body', title:'Nobody to record yet',      text:'Add an employee first, then mark their daily status and overtime here.' }
  ];
  EMPTY.forEach(cfg => {
    const tb = document.getElementById(cfg.body); if (!tb) return;
    const table = tb.closest('table'); if (!table || !table.parentElement) return;
    const box = document.createElement('div'); box.className = 'pt-empty';
    box.innerHTML = '<div class="pt-empty-ico"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M19 8v6M16 11h6"/></svg></div><strong>' + cfg.title + '</strong><span>' + cfg.text + '</span><button type="button">+ Add employee</button>';
    box.querySelector('button').addEventListener('click', () => { if (typeof toggleModal === 'function') toggleModal(true); });
    table.parentElement.insertAdjacentElement('afterend', box);
    const sync = () => box.classList.toggle('show', tb.children.length === 0);
    new MutationObserver(sync).observe(tb, { childList: true }); sync();
  });

  /* ---- 4. keyboard shortcuts: "/" jumps to search, Ctrl/Cmd+S saves ---- */
  document.addEventListener('keydown', e => {
    if (document.body.classList.contains('attendance-portal-mode') || document.body.classList.contains('paytrack-user-mode')) return;
    const t = e.target, tag = (t.tagName || '').toLowerCase(), typing = tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault(); try { if (typeof saveAllData === 'function') saveAllData(); } catch (_) {}
    } else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const s = document.getElementById('global-search'); if (s && s.offsetParent !== null) { e.preventDefault(); s.focus(); s.select(); }
    } else if (e.key === 'Escape' && t.id === 'global-search') { t.blur(); }
  });
  const saveBtn = document.querySelector('#top-bar .action-buttons button[onclick^="saveAllData"]');
  if (saveBtn) { saveBtn.title = 'Save changes (Ctrl+S)'; }
  const search = document.getElementById('global-search');
  if (search) { search.title = 'Press / to search from anywhere'; search.setAttribute('aria-keyshortcuts', '/'); }

  // initial state
  try { window.switchTab && document.body.dataset.ptTab === undefined && (function(){ let a=null; Object.keys(VIEWS).forEach(id=>{const el=document.getElementById(id); if(el && !el.classList.contains('hidden')) a=VIEWS[id];}); document.body.dataset.ptTab=a||''; document.querySelectorAll('#pt-bottom-nav button').forEach(b=>b.classList.toggle('on', b.dataset.t===NAV_FOR[a])); })(); } catch (_) {}
})();
