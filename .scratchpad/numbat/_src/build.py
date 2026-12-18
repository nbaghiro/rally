import random, pathlib
d = pathlib.Path(__file__).parent
art = (d/'art.svg.html').read_text()
css = (d/'common.css').read_text()
sb = ('<div class="sb"><span>9:41</span><span class="isl"></span><span class="r"><span class="sig">'
      '<i style="height:4px"></i><i style="height:6px"></i><i style="height:8px"></i><i style="height:11px"></i>'
      '</span><span class="bat"></span></span></div>')
rnd = random.Random(7)
stars = ''.join(f'<circle cx="{rnd.randint(0,1440)}" cy="{rnd.randint(0,520)}" r="{rnd.choice([0.8,1,1.2,1.5])}" fill="#FFF6E8" opacity="{rnd.choice([.35,.5,.7,.9])}"/>' for _ in range(140))
you = [2.9,3.1,6.4,2.6,3.0,3.8,2.4,5.9,3.3,2.8,3.5,2.7,6.0,3.0,2.9,3.6,3.2,2.8,3.1,4.0]
them = [3.4,4.1,5.2,3.9,4.6,3.8,4.4,5.8,4.0,3.7,4.9,4.2,5.0,4.3,4.1,4.6,4.0]
bars = ''
for i in range(20):
    y = you[i]; t = them[i] if i < len(them) else 0
    bars += (f'<div><i style="height:{y/7*100:.0f}%;background:var(--coral)"></i>'
             f'<i style="height:{t/7*100:.0f}%;background:var(--euc);opacity:{1 if t else 0}"></i></div>')
mini = ''
for i, v in enumerate(you[:16]):
    h = v/7*44
    mini += f'<rect x="{40+i*14}" y="{132-h:.1f}" width="9" height="{h:.1f}" rx="3" fill="{"#FF7A59" if v>5 else "#FFF6E8"}" opacity="{1 if v>5 else .35}"/>'
cal = ''
for i in range(36):
    cls = 't' if i == 35 else ('f' if i == 21 else 'p')
    cal += f'<i class="{cls}"></i>'
for name in ['index', 'app']:
    s = (d/f'{name}.src.html').read_text()
    s = (s.replace('{{CSS}}', css).replace('{{ART}}', art).replace('{{SB}}', sb).replace('{{STARS}}', stars)
          .replace('{{BARS}}', bars).replace('{{MINIBARS}}', mini).replace('{{CAL}}', cal)
          .replace('          <g></g>\n', ''))
    (d.parent/f'{name}.html').write_text(s)
print('built')
