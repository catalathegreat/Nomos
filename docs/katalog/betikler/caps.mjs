import { loadAll, CATS } from './load.mjs';
const cap={infantry:1,militia:1,special_forces:1.5,machine_gun:2.5,atgm:10,tank:6,ifv:6,artillery:70,mortar:20,rocket_artillery:500,manpads:8,aa_gun:10,sam:400,radar:600,fighter:2000,bomber:8000,helicopter:300,drone:3000,warship:200,missile_ship:500,submarine:500,hq:150,logistics:100,ew:300,loitering_munition:2000,carrier:1200};
const all=loadAll();
for(const k of CATS)for(const r of all[k]){ if(r.rangeKm>cap[k])console.log('MENZIL',r.id,r.rangeKm); if(Math.round(r.rangeKm*100)!==r.rangeKm*100)console.log('ONDALIK',r.id,r.rangeKm);
 // v21: tek kullanimlik muhimmat loitering_munition'a tasindi; drone ve yeni kategorilerde carpan 1
 if(!['rocket_artillery','sam'].includes(k)&&r.multiplier!==1)console.log('CARPAN',r.id,r.multiplier);
 if((r.sources||[]).length<2) console.log('TEK KAYNAK',r.id);
}
