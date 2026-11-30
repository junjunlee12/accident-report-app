import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import templateUrl from '../assets/report-template.hwpx?url'

const REPORT_TITLE = '재난(산업재해)발생보고서'
const DRILL_REPORT_TITLE = '(모의훈련) 재난(산업재해 발생보고서)'

function applyDrillTitle(section) {
  const ruleWidth = 34000
  return section.replace(REPORT_TITLE, DRILL_REPORT_TITLE)
    .replace(/<hp:line\b[\s\S]*?<\/hp:line>/, rule => rule
      .replaceAll('width="22313"', `width="${ruleWidth}"`)
      .replace('centerX="11156"', `centerX="${ruleWidth / 2}"`)
      .replace('e1="223.13"', `e1="${ruleWidth / 100}"`))
}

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

function pictureXml(template, photo, index, maxWidth, maxHeight) {
  const scale = Math.min(maxWidth / photo.width, maxHeight / photo.height)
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

// HWPX stores dimensions in 1/7200-inch units. Reserve room for line
// wrapping and the report title before assigning the photo row its height.
function estimatedCellHeight(cell) {
  const [, width, minimum] = cell.match(/<hp:cellSz width="(\d+)" height="(\d+)"/)
  const lineWidth = (Number(width) - 420) / 1000
  const paragraphs = cell.match(/<hp:p\b[^>]*>[\s\S]*?<\/hp:p>/g) ?? []
  let lines = 0
  for (const paragraph of paragraphs) {
    const text = [...paragraph.matchAll(/<hp:t>([\s\S]*?)<\/hp:t>/g)].map(match => match[1]).join('')
    for (const line of text.split('<hp:lineBreak/>')) {
      const plain = line.replace(/&(?:amp|lt|gt|quot|apos);/g, '&')
      const units = [...plain].reduce((sum, char) => sum + (/^[\x00-\x7F]$/.test(char) ? 0.62 : 1), 0)
      lines += Math.max(1, Math.ceil(units / lineWidth))
    }
  }
  return Math.max(Number(minimum), lines * 1700 + 282)
}

const rowPattern = /<hp:tr>[\s\S]*?<\/hp:tr>/g
const cellPattern = /<hp:tc\b[\s\S]*?<\/hp:tc>/g
const picturePattern = /<hp:pic\b[\s\S]*?<\/hp:pic>/g

function appendixParagraph(content, { newPage = false, heading = false } = {}) {
  return `<hp:p id="0" paraPrIDRef="17" styleIDRef="0" pageBreak="${Number(newPage)}" columnBreak="0" merged="0"><hp:run charPrIDRef="${heading ? 14 : 17}">${content}</hp:run></hp:p>`
}

function layOutPhotos(section, photos) {
  const rows = section.match(rowPattern)
  const photoRowIndex = rows.findIndex(row => row.includes('⑩사진'))
  const originalPhotoRow = rows[photoRowIndex]
  const [labelCell, leftCell, rightCell] = originalPhotoRow.match(cellPattern)
  const photoTemplates = originalPhotoRow.match(picturePattern)
  const bodyHeight = rows.reduce((height, row, index) => {
    if (index === photoRowIndex || index === photoRowIndex + 1) return height
    return height + Math.max(...row.match(cellPattern).map(cell => {
      return /rowSpan="1"/.test(cell) ? estimatedCellHeight(cell) : 0
    }))
  }, 0)
  const maxPhotoHeight = Math.min(22000, 67000 - bodyHeight)
  const useAppendix = photos.length > 2 || (photos.length > 0 && maxPhotoHeight < 5500)
  const twoColumns = photos.length === 2 && !useAppendix
  const photoWidth = twoColumns ? 18425 : 37300
  const pictures = photos.map((photo, index) => pictureXml(
    photoTemplates[index % 2], photo, index,
    useAppendix ? 22400 : photoWidth,
    useAppendix ? 28500 : maxPhotoHeight,
  ))
  const rowHeight = useAppendix || !photos.length ? 2200 : 282 + Math.max(...photos.map(photo =>
    Math.round(Math.min(maxPhotoHeight, photoWidth * photo.height / photo.width)),
  ))
  const setHeight = cell => cell.replace(/(<hp:cellSz width="\d+" height=")\d+/, (_, prefix) => prefix + rowHeight)
  const firstCell = setHeight(labelCell.replace('rowSpan="2"', 'rowSpan="1"'))
  const placePicture = (cell, content) => setHeight(cell
    .replace('paraPrIDRef="0"', 'paraPrIDRef="17"')
    .replace(picturePattern, content))
  let photoCell = placePicture(
    leftCell, useAppendix ? '<hp:t>붙임 현장 및 피해사진 참조</hp:t>' : pictures[0] ?? '<hp:t/>',
  )
  if (!twoColumns) {
    photoCell = photoCell.replace('colSpan="4"', 'colSpan="7"').replace('width="19054"', 'width="38109"')
  }
  const secondCell = twoColumns ? placePicture(rightCell, pictures[1]) : ''
  const newPhotoRow = `<hp:tr>${firstCell}${photoCell}${secondCell}</hp:tr>`
  const body = section
    .replace(originalPhotoRow + rows[photoRowIndex + 1], newPhotoRow)
    .replace(/rowAddr="(1[1-3])"/g, (_, index) => `rowAddr="${Number(index) - 1}"`)
    .replace(/(<hp:tbl\b[^>]*?)pageBreak="NONE"([^>]*?)rowCnt="14"/, '$1pageBreak="CELL"$2rowCnt="13"')
    .replace(/(<hp:tbl\b[^>]*><hp:sz\b[^>]*? height=")\d+/, (_, prefix) => prefix + (bodyHeight + rowHeight))
  if (!useAppendix) return body

  let appendix = ''
  for (let index = 0; index < pictures.length; index += 2) {
    if (index % 4 === 0) {
      appendix += appendixParagraph('<hp:t>붙임  현장 및 피해사진</hp:t>', { newPage: true, heading: true })
    }
    const pair = pictures.slice(index, index + 2)
    const caption = pair.map((_, offset) => `사진 ${index + offset + 1}`).join(' · ')
    appendix += appendixParagraph(`<hp:t>${caption}</hp:t>`)
    appendix += appendixParagraph(pair.join('<hp:t>　</hp:t>'))
  }
  return body.replace('</hs:sec>', appendix + '</hs:sec>')
}

export function fillReportTemplate(template, report, department) {
  const entries = unzipSync(template)
  const fields = reportFields(report, department)
  const photos = report.photos
  const filledSection = strFromU8(entries['Contents/section0.xml'])
    .replace('조치 및 결과~', '조치 및 결과')
    .replace(/\{\{(\w+)\}\}/g, (_, field) => escapeXml(fields[field]))
  const section = layOutPhotos(report.isMockDrill ? applyDrillTitle(filledSection) : filledSection, photos)
  const manifest = photos.map((photo, index) => {
    const path = `BinData/photo${index}.jpg`
    entries[path] = Uint8Array.from(atob(photo.data.slice('data:image/jpeg;base64,'.length)), char => char.charCodeAt(0))
    return `<opf:item id="photo${index}" href="${path}" media-type="image/jpeg" isEmbeded="1"/>`
  }).join('')
  entries['Contents/section0.xml'] = strToU8(section)
  const content = strFromU8(entries['Contents/content.hpf']).replace('{{images}}', manifest)
  entries['Contents/content.hpf'] = strToU8(report.isMockDrill ? content.replace(REPORT_TITLE, DRILL_REPORT_TITLE) : content)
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
