"""Makes the guest-list templates people download from the Guests panel (G1):
templates/guest-list-{en,ka}.xlsx and templates/guest-list-{en,ka}.csv.

Usage: python3 tools/guest_template.py   (needs openpyxl: pip install openpyxl)

The first sheet ("Guests") has only the heading row, with dropdowns for Side, Meal and Child, so nothing in it is a
made-up guest. A second sheet explains the columns and shows examples; the planner's import reads only the first
sheet. The headings and values are ones js/import.js recognises (HEAD, sideOf, mealOf, yes), so the file imports
with no column mapping. Household is left out (households come from the quick list, G2/G5).
Re-run it after changing the columns, and keep it in step with js/import.js."""
import csv, math, os
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'templates')
ROWS = 600  # rows that get the dropdowns

T = {
    'en': dict(
        sheet='Guests', help='How to fill in',
        cols=['Name', 'Side', 'Group', 'Role', 'Meal', 'Child', 'Allergies'],
        widths=[30, 16, 26, 18, 18, 10, 28],
        role=['Best man', 'Maid of honour', 'Bridesmaid', 'Groomsman'],
        side=["Bride's side", "Groom's side", 'Both'],
        meal=['Meat', 'Fish', 'Vegetarian', 'Vegan', 'Kids menu'],
        child=['Yes', 'No'],
        title='Your guest list for Supra',
        lines=[
            'Write one guest per row on the "Guests" sheet. Only the name is needed; the rest helps you seat people.',
            "Name: first name and surname, for example Nino Beridze.",
            "Side: whose guest they are. Pick from the list: Bride's side, Groom's side or Both.",
            "Group: who they are to you, for example Bride's family, University friends, Work. Guests of one group can be seated together.",
            'Role: only for the wedding party (best man, maid of honour, bridesmaids, groomsmen); leave it empty for other guests. Supra can seat them beside the couple.',
            'Meal: pick from the list, or leave it empty.',
            'Child: Yes for children.',
            'Allergies: anything the kitchen should know.',
            'When you are done, open your event in Supra, go to Guests, Add guests, Import from Excel, and choose this file.',
        ],
        ex_head='Examples',
        examples=[
            ['Nino Beridze', "Bride's side", "Bride's family", '', 'Fish', '', ''],
            ['Giorgi Kapanadze', "Groom's side", "Groom's friends", 'Best man', 'Meat', '', 'Nuts'],
            ['Mariam Lomidze', 'Both', 'University friends', 'Maid of honour', 'Vegetarian', '', ''],
            ['Luka Beridze', "Bride's side", "Bride's family", '', 'Kids menu', 'Yes', ''],
        ],
    ),
    'ka': dict(
        sheet='სტუმრები', help='როგორ შევავსო',
        cols=['სახელი და გვარი', 'მხარე', 'ჯგუფი', 'როლი', 'კერძი', 'ბავშვი', 'ალერგიები'],
        widths=[30, 20, 28, 22, 24, 10, 28],
        role=['სიძის მეჯვარე', 'პატარძლის მეჯვარე', 'პატარძლის მეგობარი', 'სიძის მეგობარი'],
        side=['პატარძლის მხარე', 'სიძის მხარე', 'ორივე მხარე'],
        meal=['ხორციანი მენიუ', 'თევზის მენიუ', 'ვეგეტარიანული მენიუ', 'ვეგანური მენიუ', 'საბავშვო მენიუ'],
        child=['კი', 'არა'],
        title='სტუმრების სია Supra-სთვის',
        lines=[
            'ფურცელზე „სტუმრები“ თითო სტრიქონში ერთი სტუმარი ჩაწერე. სავალდებულოა მხოლოდ სახელი; დანარჩენი დასხდომაში დაგეხმარება.',
            'სახელი და გვარი: მაგალითად, ნინო ბერიძე.',
            'მხარე: ვისი სტუმარია. აირჩიე სიიდან: პატარძლის მხარე, სიძის მხარე ან ორივე მხარე.',
            'ჯგუფი: ვინ არის თქვენთვის, მაგალითად პატარძლის ოჯახი, უნივერსიტეტის მეგობრები, სამსახური. ერთი ჯგუფის სტუმრებს ერთად დასვამთ.',
            'როლი: მხოლოდ მეჯვარეებისა და წყვილის მეგობრებისთვის; სხვა სტუმრებთან ცარიელი დატოვე. Supra მათ წყვილის გვერდით დასვამს.',
            'კერძი: აირჩიე სიიდან ან დატოვე ცარიელი.',
            'ბავშვი: ბავშვებისთვის აირჩიე „კი“.',
            'ალერგიები: რაც სამზარეულომ უნდა იცოდეს.',
            'როცა დაასრულებ, Supra-ში გახსენი შენი ღონისძიება: სტუმრები → სტუმრების დამატება → Excel-ის ფაილიდან ატვირთვა, და აირჩიე ეს ფაილი.',
        ],
        ex_head='მაგალითები',
        examples=[
            ['ნინო ბერიძე', 'პატარძლის მხარე', 'პატარძლის ოჯახი', '', 'თევზის მენიუ', '', ''],
            ['გიორგი კაპანაძე', 'სიძის მხარე', 'სიძის მეგობრები', 'სიძის მეჯვარე', 'ხორციანი მენიუ', '', 'თხილი'],
            ['მარიამ ლომიძე', 'ორივე მხარე', 'უნივერსიტეტის მეგობრები', 'პატარძლის მეჯვარე', 'ვეგეტარიანული მენიუ', '', ''],
            ['ლუკა ბერიძე', 'პატარძლის მხარე', 'პატარძლის ოჯახი', '', 'საბავშვო მენიუ', 'კი', ''],
        ],
    ),
}
HEAD_FILL = PatternFill('solid', fgColor='F1E7E1')  # tablecloth
WINE = '7A2335'


def col(i):
    return chr(ord('A') + i)


def lst(values):
    return '"' + ','.join(values) + '"'


def make(lang):
    c = T[lang]
    wb = Workbook()
    ws = wb.active
    ws.title = c['sheet']
    ws.append(c['cols'])
    for i, w in enumerate(c['widths']):
        ws.column_dimensions[col(i)].width = w
        cell = ws.cell(row=1, column=i + 1)
        cell.font = Font(bold=True, color=WINE)
        cell.fill = HEAD_FILL
        cell.alignment = Alignment(vertical='center')
    ws.row_dimensions[1].height = 24
    ws.freeze_panes = 'A2'
    for i, values in ((1, c['side']), (3, c['role']), (4, c['meal']), (5, c['child'])):
        dv = DataValidation(type='list', formula1=lst(values), allow_blank=True, showErrorMessage=False)
        ws.add_data_validation(dv)
        dv.add(f'{col(i)}2:{col(i)}{ROWS}')

    hs = wb.create_sheet(c['help'])
    last = col(len(c['cols']) - 1)
    hs.append([c['title']])
    hs['A1'].font = Font(bold=True, size=14, color=WINE)
    hs.append([])
    # each instruction spans the example table's width, wrapped, so the examples below line up with the columns
    for line in c['lines']:
        hs.append([line])
        r = hs.max_row
        hs.merge_cells(f'A{r}:{last}{r}')
        hs.cell(row=r, column=1).alignment = Alignment(wrap_text=True, vertical='top')
        hs.row_dimensions[r].height = 16 * math.ceil(len(line) / 110)
    hs.append([])
    hs.append([c['ex_head']])
    hs.cell(row=hs.max_row, column=1).font = Font(bold=True)
    start = hs.max_row + 1
    hs.append(c['cols'])
    for r in c['examples']:
        hs.append(r)
    for i in range(len(c['cols'])):
        hs.cell(row=start, column=i + 1).font = Font(bold=True, color=WINE)
        hs.cell(row=start, column=i + 1).fill = HEAD_FILL
    for i, w in enumerate(c['widths']):
        hs.column_dimensions[col(i)].width = w
    wb.save(os.path.join(OUT, f'guest-list-{lang}.xlsx'))

    # CSV: the heading row only (UTF-8 with BOM so Excel shows Georgian letters)
    with open(os.path.join(OUT, f'guest-list-{lang}.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        csv.writer(f).writerow(c['cols'])


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for lang in T:
        make(lang)
    print('wrote', ', '.join(sorted(os.listdir(OUT))))
