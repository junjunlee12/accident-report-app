import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import templateUrl from '../assets/report-template.hwpx?url'

const escapeXml = value => String(value ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char])
  .replace(/\r\n?|\n/g, '<hp:lineBreak/>')

function reportFields(report, department) {
  const [year, month, day] = report.date.split('-')
  const [hour = '-', minute = '-'] = (report.time || '').split(':').filter(Boolean)
  const weekday = '일월화수목금토'[new Date(report.date + 'T00:00:00Z').getUTCDay()]
  const person = report.personNone ? {} : report
  return {
    department,
    location: report.location,
    year,
    monthDay: ` ${Number(month)}월 ${Number(day)}`,
    hour,
    minute,
    weekday,
    weather: report.weather || '-',
    temperature: report.temperature ? `${report.temperature}도` : '-',
    company: person.displayCompany,
    rank: person.rank,
    name: person.name,
    birthDate: person.birthDate,
    employment: person.employmentDate,
    description: [
      report.isMockDrill && '[모의훈련]',
      report.projectName,
      report.isVehicleAccident && `차량번호 ${report.vehicleNumber}`,
      report.description,
      (person.workExperienceYears || person.workExperienceMonths) &&
        `동업무경력: ${person.workExperienceYears || 0}년 ${person.workExperienceMonths || 0}개월`,
    ].filter(Boolean).join('\n'),
    externalReport: report.externalReportStatus === 'yes'
      ? `신고함 · ${report.externalReportDetail}`
      : '신고하지 않음',
    cause: report.cause,
    humanDamage: report.damageHuman ? report.damageHumanDetail : '없음',
    propertyDamage: report.damageProperty ? report.damagePropertyDetail : '없음',
    action: report.action,
    opinion: report.opinion,
  }
}

function pictureXml(template, photo, index) {
  const scale = Math.min(18425 / photo.width, 17007 / photo.height)
  const width = Math.round(photo.width * scale)
  const height = Math.round(photo.height * scale)
  return template
    .replace(/(<hp:pic id=")\d+/, (_, prefix) => prefix + (1153793400 + index))
    .replace(/zOrder="\d+"/, `zOrder="${2 + index}"`)
    .replace(/instid="\d+"/, `instid="${80051576 + index}"`)
    .replace(/image[12](?=")/, `photo${index}`)
    .replace(/(<hp:(?:orgSz|curSz|sz) )width="\d+" height="\d+"/g, `$1width="${width}" height="${height}"`)
    .replace(/centerX="\d+" centerY="\d+"/, `centerX="${width >> 1}" centerY="${height >> 1}"`)
    .replace(/<hc:scaMatrix e1="[^"]+" e2="0" e3="0" e4="0" e5="[^"]+"/, '<hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1"')
    .replace(/x="[1-9]\d*"/g, `x="${width}"`)
    .replace(/y="[1-9]\d*"/g, `y="${height}"`)
    .replace(/right="\d+" top="0" bottom="\d+"/, `right="${width}" top="0" bottom="${height}"`)
    .replace(/dimwidth="\d+" dimheight="\d+"/, `dimwidth="${width}" dimheight="${height}"`)
}

export function fillReportTemplate(template, report, department) {
  const entries = unzipSync(template)
  const fields = reportFields(report, department)
  const photos = report.photos
  let slot = 0
  const section = strFromU8(entries['Contents/section0.xml'])
    .replace(/<hp:pic\b[\s\S]*?<\/hp:pic>/g, picture => {
      const column = slot++
      return photos.map((photo, index) => index % 2 === column
        ? pictureXml(picture, photo, index)
        : '').filter(Boolean).join('<hp:t><hp:lineBreak/></hp:t>')
    })
    .replace(/\{\{(\w+)\}\}/g, (_, field) => escapeXml(fields[field]))
  const manifest = photos.map((photo, index) => {
    const path = `BinData/photo${index}.jpg`
    entries[path] = Uint8Array.from(atob(photo.data.slice('data:image/jpeg;base64,'.length)), char => char.charCodeAt(0))
    return `<opf:item id="photo${index}" href="${path}" media-type="image/jpeg" isEmbeded="1"/>`
  }).join('')
  entries['Contents/section0.xml'] = strToU8(section)
  entries['Contents/content.hpf'] = strToU8(strFromU8(entries['Contents/content.hpf']).replace('{{images}}', manifest))
  return zipSync({ mimetype: [entries.mimetype, { level: 0 }], ...Object.fromEntries(
    Object.entries(entries).filter(([name]) => name !== 'mimetype'),
  ) })
}

export async function generateHWPX(report, department) {
  const response = await fetch(templateUrl)
  if (!response.ok) throw new Error('한글 보고서 서식을 불러오지 못했습니다.')
  const template = new Uint8Array(await response.arrayBuffer())
  return new Blob([fillReportTemplate(template, report, department)], { type: 'application/hwp+zip' })
}

export async function zipReportForEmail(document, filename) {
  const bytes = new Uint8Array(await document.arrayBuffer())
  return new Blob([zipSync({ [filename]: [bytes, { level: 0 }] })], { type: 'application/zip' })
}
