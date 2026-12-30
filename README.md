# Factory Worker Simulator

3D gyári szimulátor Node.js szerverrel, legfeljebb 4 játékosnak.

## Futtatás a saját gépen
Node.js 18 vagy újabb kell.

    npm install
    npm start

Ezután nyisd meg: http://localhost:3000

## Feltöltés GitHubra
Hozz létre egy üres repót a github.com oldalon, majd ebben a mappában:

    git init
    git add .
    git commit -m "Első verzió"
    git branch -M main
    git remote add origin https://github.com/FELHASZNALONEV/REPO.git
    git push -u origin main

## Online elérés
A GitHub Pages nem futtat Node.js szervert, ezért külön tárhely kell, például a Render:
1. Lépj be a render.com oldalon a GitHub-fiókoddal.
2. New → Blueprint, és válaszd ki a repót (a `render.yaml` beállít mindent).
3. A kapott `https://….onrender.com` címet küldd el a barátaidnak.

## Többjátékos
Mindenki ugyanazt a címet nyitja meg. Az egyik játékos szervert indít, a többiek az 5 karakteres kóddal csatlakoznak.
Ha a házigazda bezárja az oldalt, vagy a szerver újraindul, a játszma véget ér.

## Frissítés
Cseréld le a `index.html` fájlt az új verzióra, majd commit és push.
