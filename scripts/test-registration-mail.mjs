// One real diagnostic email, no new user account. Provider acceptance is not inbox delivery.
import {readFileSync} from 'node:fs';
import {sendMail} from '../src/mail.js';
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
const dest=config.vars.REGISTRATION_NOTIFY_EMAIL;
if(config.name!=='beis-hamidrash'||config.vars.APP_ORIGIN!=='https://beis-hamidrash.pages.dev'||dest!=='beishamidrashhaeurech@gmail.com')throw Error('Unexpected mail-test target.');
const env={...config.vars,BREVO_API_KEY:process.env.BREVO_API_KEY,RESEND_API_KEY:process.env.RESEND_API_KEY};
await sendMail(env,dest,'בדיקת הודעות הרשמה — בית המדרש','זוהי הודעת בדיקה יזומה מבית המדרש הערוך. כתובת זו מוגדרת לקבל הודעה על כל בקשת הרשמה חדשה. אם הודעה זו התקבלה, נא לבדוק שהיא מופיעה בתיבת הדואר הנכנס ולא בדואר הזבל.\n\n'+config.vars.APP_ORIGIN+'/');
console.log('Mail provider accepted the real registration-notification test. Inbox delivery must be confirmed by the mailbox owner.');
