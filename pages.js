'use strict';

// Information pages brought over from the old Google Site (sites.google.com/view/dietchamba).
// The wording is the old site's own, with spelling slips corrected (25 Dec 2026). Each page has the address #about/<id>.
//   id     address, never change it once shared
//   group  heading it stands under on the About DIET page
//   html   the text; only this file writes it, so it is used as it is
const SITE_GROUPS = ['About us', 'Branches of DIET', 'Contact and links'];
const SITE_PAGES = [
  { id: 'welcome', group: 'About us', title: 'Welcome to DIET Chamba', html: `
    <img src="images/diet-saru.jpg" width="1024" height="637" alt="The DIET building at Saru, Chamba">
    <p>District Institute of Education and Training (DIET), Chamba was established in 1994 in compliance to achieve the goal in the National Policy of Education, 1986 to play a meaningful role in the education system. Earlier in Chamba District there was a BTS (Basic Training School) in Chowari and in the year 1994 it was shifted and upgraded to DIET Chamba at Saru. It is situated in rural hilly area and is 11 K.M. from Chamba District head quarter on the Chamba Pathankot highway. (Map attached).</p>
    <p>It is situated in the serene environment overlooking Bhadharkali lake. The total area of campus is 2.24 hectares and total carpet area of the building is 1296 sq. m. which includes administrative block (Principal's office, Class rooms and seminar hall and labs) hostels (Boys &amp; Girls). Play ground is under development (Approx. 1800 sq feet) South-eastern aspect of the institute is endowed with rich floral species mainly consists of Pinus roxburghii and saplings of Cedrus deodara. North-western aspect mainly consists of Liusneia and Pinus roxburghii.</p>
    <p>The District Institute of Education and Training (DIET), managed by Principal DIET and is a nodal institute of the district for all the activities of SSA (Samagra Shiksha Abhiyan) at the district. All the lecturers of DIET Chamba are working as ex-officio coordinator for running all the interventions under SSA/RMSA along with pre-service teacher training to student teachers of D. El. Ed. training programme.</p>
    <p>District Institute of Education and Training (DIET) is a nodal agency for providing academic and resource support at the grassroot level for the success of various strategies and programmes undertaken in the areas of elementary and adult education with special reference to Universalisation of Primary Elementary Education and National Literacy Mission (NLM) targets with regards to functional literacy in 15-35 age group. DIETs are the special institutions established with the special aim of improving primary education.</p>
    <p>The major functions of DIETs are pre-service education at primary level, in-service education to primary teachers and non-formal and adult education functionaries, resource support to primary schools and adult education centres and action research in the area of Primary Education and Adult Education.</p>
    <p><a href="https://goo.gl/maps/tsR24EGT7ityyXQTA" target="_blank" rel="noopener noreferrer">Location on Google Map</a></p>
  ` },
  { id: 'functions', group: 'About us', title: 'Functions of DIET', html: `
    <p>Every DIET has to perform three types of functions as envisaged in the Programme of Action (NPE, 1986). These are as follows:</p>
    <h3>I TRAINING AND ORIENTATION OF THE FOLLOWING TARGET GROUPS:</h3>
    <ul>
      <li>Elementary school Teachers (pre-service and in-service education).</li>
      <li>Headmasters, Heads of school complexes and Education Officers at the Block level.</li>
      <li>Instructors and Supervisors of Non-Formal and Adult Education Centres</li>
      <li>Members of District Board of Education, Village Education Committees, Community Leaders, Youth and other Volunteers</li>
      <li>Resource Persons who will conduct suitable programmes for the target groups.</li>
    </ul>
    <h3>II ACADEMIC AND RESOURCES SUPPORT TO THE ELEMENTARY AND EDUCATION SYSTEM IN THE DISTRICT BY:</h3>
    <ul>
      <li>Extension activities and interaction with the field</li>
      <li>Provision of service of a resource and learning centre for teachers and instructors</li>
      <li>Development of locally relevant materials, teaching aids, evaluation tools, etc.</li>
      <li>Serving as an evaluation centre for elementary schools and programmes for NFE/AE</li>
    </ul>
    <h3>III ACTION RESEARCH AND EXPERIMENTATION:</h3>
    <p>To deal with specific problems of the district in achieving the objectives in the areas of elementary and adult education. DIETs are a part of the larger strategy to achieve national goals in the areas of elementary and adult education. DIETs cannot, therefore, function in isolation and must play the role of supplementing and complementing the roles of other organizations.</p>
  ` },
  { id: 'programmes', group: 'About us', title: 'Programmes &amp; Schemes', html: `
    <p>Presently DIET is running two year D.El.Ed. course with an annual intake of 200 students.</p>
    <h3>1. Pre-service teacher training programme</h3>
    <p>DIET Chamba provides training (2-year diploma course) for pre-service elementary school teachers. The curriculum for the said course was recently developed and provided by the State Council of Educational Research and Training, Solan.</p>
    <h3>2. Short term in-service teacher training programmes</h3>
    <p>DIET Chamba also organizes a number of short term training programmes, capacity building workshops, development of TLMs and other SSA programmes. It conducts various programmes for the Heads of schools, in-service elementary school teachers and educational officers at the cluster and block levels.</p>
    <h3>3. Research and Action Research</h3>
    <p>DIET Chamba undertakes research work in elementary education of the district and work with the teachers to undertake ‘Action research’ to solve the problems in school activities</p>
  ` },
  { id: 'organizational-chart', group: 'About us', title: 'Organizational Chart', html: `
    <img class="plain" src="images/organizational-chart.jpg" width="497" height="433" alt="Chart: the Principal at the top; under the Principal, Lecturer and Sr. Assistant; Grade IV under Lecturer; Jr. Assistant, Assistant Librarian, Steno and Lab Assistant under Sr. Assistant">
  ` },
  { id: 'library-samagra-shiksha', group: 'About us', title: 'Library and Samagra Shiksha', html: `
    <h3>LIBRARY</h3>
    <p>The library which is also used as reading room is in top floor of the administrative block. It has sitting capacity of 60 students. The books are maintained in categories systematically. Latest books are contained in this library along with old books from Basic Training School. The books are related to educational &amp; general topics. Educational Journal of NCERT is recently subscribed. There are 3385 books at present. The timing of library is 10 a.m. to 5 p.m. Two newspapers are also subscribed for the library.</p>
    <h3>Samagra Shiksha (SSA/RMSA)</h3>
    <p>District Project Office has been established in the DIET. The Deputy Director of Education (Elementary) is the ex-officio Deputy Project Coordinator (DPC) at District level in SSA. Also District Project Office has been established in the DIET. The Deputy Director of Education (Secondary) is the ex-officio Deputy Project Coordinator (DPC) at District level in RMSA District Project Officer/Principal DIET will assist DPC. He /She shall have the power and responsibilities to carry out the various initiatives for SSA in consultation with the Deputy Commissioner who is the Chairman of SSA/RMSA. In DIET from 2002-03 onwards SSA, in 2013-14 RMSA and 2017-18 Samagra Shiksha programme has been implemented in the district. Principal DIET is acting as District Project Officer Samagra Shiksha and Lecturers are ex-officio coordinators for Samagra Shiksha.</p>
  ` },
  { id: 'branches', group: 'Branches of DIET', title: 'Academic branches', html: `
    <p>As per DIET norms there are 8 (eight) branches in our DIET. The posts in some branches are lying vacant due to non-availability of lecturers in that particular field.</p>
    <table>
      <thead><tr><th>S.No.</th><th>Branch</th><th>Name of the Post</th></tr></thead>
      <tbody>
        <tr><td>1</td><td>Administration</td><td>Principal</td></tr>
        <tr><td>2</td><td><a href="#about/pste">PSTE</a></td><td>i. Lecturer Education<br>ii. Lecturer Psychology<br>iii. Lecturer Physics<br>iv. Lecturer Maths<br>v. Lecturer Hindi<br>vi. Lecturer English<br>vii. Lecturer Fine arts</td></tr>
        <tr><td>3</td><td><a href="#about/ific">IFIC</a></td><td>i. Lecturer Science<br>ii. Lecturer Physical Education<br>iii. Lecturer Music<br>iv. Lecturer S. Science</td></tr>
        <tr><td>4</td><td><a href="#about/dru">DRU</a></td><td>i. Lecturer Social Science</td></tr>
        <tr><td>5</td><td><a href="#about/planning-management">P &amp; M</a></td><td>i. Lecturer P&amp;M<br>ii. Lecturer Statistician</td></tr>
        <tr><td>6</td><td><a href="#about/et">ET</a></td><td>i. Lecturer Edu. Tech.<br>ii. Lecturer Computer</td></tr>
        <tr><td>7</td><td><a href="#about/cmde">CMDE</a></td><td>i. Lecturer Edu.</td></tr>
        <tr><td>8</td><td><a href="#about/work-experience">W.E.</a></td><td>i. Lecturer Work Experience<br>ii. Yoga Teacher</td></tr>
      </tbody>
    </table>
  ` },
  { id: 'pste', group: 'Branches of DIET', title: 'Pre-Service Teacher Education (PSTE)', html: `
    <ol>
      <li>To serve as the nodal branch for the following.</li>
      <li>Organizing Pre-Service course for elementary school Teachers.</li>
      <li>Propagation of
        <ul>
          <li>Learner centered education.</li>
          <li>Education for personality development (including value and culture education) through training extension, preparation of suitable teaching aids action research etc.</li>
          <li>All general matters concerning teaching methodology.</li>
          <li>Provision of psychological counseling and guidance service to school.</li>
          <li>All matters relating to learning by children of disadvantaged groups.</li>
          <li>Education of children with major handicaps and other mild (Physical &amp; mental) handicaps.</li>
          <li>Education of the gifted</li>
        </ul>
      </li>
      <li>To conduct such in-service programmes (for elementary teacher)</li>
      <li>To provide inputs into programmes/ activities of all other branches such as:-
        <ul>
          <li>In service programmes for Elementary teacher.</li>
          <li>Training programmes for Special Training Centers (STC) instructors.</li>
          <li>Development of locally relevant curriculum, TLM, low cost teaching Aids, testing and Evaluation tools/ techniques etc.</li>
          <li>Field interaction (including extension) activities to provide resource and learning support to elementary schools and Special training centers.</li>
          <li>Action research especially in ways to improve learning by children of disadvantaged groups and in education of the gifted.</li>
          <li>Maintenance of Science lab, Psychology, equipment, resource room for education of disabled children, rooms for art education and of equipment and facilities for sports &amp; physical education.</li>
        </ul>
      </li>
      <li>Promotion of and support to co-curricular activities in areas related to the substantive work of the branch e.g. debates and elocution, literature, science fairs, visual and performing Arts, sports &amp; physical education competitions, Yoga, Hobbies etc.</li>
    </ol>
  ` },
  { id: 'ific', group: 'Branches of DIET', title: 'In-Service Programmes, Field Interaction and Innovation Coordination (IFIC)', html: `
    <ol>
      <li>To assist educational authorities in planning and co-ordination of in-service education programmes for elementary teachers throughout the district and to plan and co-ordinate such programmes held in the DIET, pursuant to this, the branch would:-
        <ul>
          <li>Identify training needs of elementary teachers in the district and prepare a perspective plan for meeting such needs.</li>
          <li>Prepare an annual calendar of all programme to be held in the DIET and</li>
          <li>Help concerned authorities in preparing an annual calendar of in-service programme to be held outside the DIET.</li>
        </ul>
      </li>
      <li>To serve as the nodal branch for organizing:
        <ul>
          <li>All those in-service education programmes for teachers and Headmasters at the Institute, whose content does not relate exclusively or pre-dominantly to any one branch i.e. programmes of a relatively general omnibus nature.</li>
          <li>Orientation programmes for resource person who would conduct in-service programmes for teacher at other centers in the district (i.e. outside the DIET).</li>
          <li>In-service education programmes for teachers in the distance/ distance-cum-contact modes.</li>
        </ul>
      </li>
      <li>To evaluate and monitor the quality and efficacy of In-service programmes held in and outside the DIET and to strive for their continuous improvement.</li>
      <li>To maintain a database on all person, except STC personnel, who undergo training at the institute and to organize follow-up activity pursuant to such training, through correspondence, visits, transmission of printed material etc.</li>
      <li>To serve as a reference and resource centre for teachers who wish to continue their education</li>
      <li>To act as the nodal branch for all action research and field interaction activities of the Institute which would include :-
        <ul>
          <li>Co-ordination of in-house action research activities and dissemination of its results.</li>
          <li>Acting as a clearing house for information on results of all studies, research, innovation etc. in the area of Elementary Education whenever undertaken.</li>
          <li>Publication of a periodic newsletter, UDISE Format, Brochure on SSA activities &amp; achievements to be sent to every elementary school &amp; Special Training Centre in the district.</li>
        </ul>
      </li>
    </ol>
  ` },
  { id: 'dru', group: 'Branches of DIET', title: 'District Resource Unit (DRU)', html: `
    <ol>
      <li>To assist educational authorities in planning and coordination of training programmes for Sakshar Bharat Abhiyan /AE personnel throughout the district and to provide necessary support to such programmes organized outside the DIET.</li>
      <li>To serve as the nodal branch for organizing AE activities:</li>
      <li>Programmes of induction training and continuing education for instructors and supervisors/ preraks of ZSS to be organized in the DIET.</li>
      <li>To evaluate and monitor the quality and efficacy of training programmes for AE personnel held in and outside the DIET and to strive for their continuous improvement as BRCCs are ex-officio member secretary Block Saksharata Samitis of district Chamba</li>
      <li>To maintain a data base on all NRST/ STC/AE Personnel who undergo trainings at the Institute and to organize follow up activities pursuant to such training.</li>
      <li>To undertake with the help of other concerned branches, the following activities vis-à-vis curriculum, basic and post literacy teaching learning material, low cost teaching and evaluation tools for NRST/AE/STC.</li>
      <li>To undertake field interaction (including extension) work vis-à-vis the NRST/ AE/STC projects and centers in the district and to act as the referral unit for academic problems thrown up by the field in the areas of NRST/AE/STC programmes (including by harnessing traditional media).</li>
      <li>To undertake action research in all areas relevant for making NRST/STC/AE more effective-in collaboration with other branches, to the extent necessary.</li>
      <li>To provide NRST/AE/STC related inputs all programmes of the institute not listed above, especially pre-service and in-service education programmes for teachers.</li>
    </ol>
  ` },
  { id: 'planning-management', group: 'Branches of DIET', title: 'Planning and Management (P&amp;M)', html: `
    <ol>
      <li>To organize the workshops/seminars for heads of faculties in DIET.</li>
      <li>To assist in evaluation of DIET programmes</li>
      <li>To assist the district educational boards.</li>
      <li>To start micro planning, specially school mapping or school campus.</li>
      <li>Universalisation of early education programmes etc.</li>
      <li>To assist and conduct the survey of research work, innovation and practical projects.</li>
      <li>To assist the district education Boards in respect of planning for education of edu. Problems and to suggest the solution of SC &amp; ST and minorities dissimilarities.</li>
    </ol>
  ` },
  { id: 'et', group: 'Branches of DIET', title: 'Educational Technology (ET)', html: `
    <ol>
      <li>To develop effective and low cost teaching aids for various subjects for elementary education &amp; elementary teacher education with the help of concerned staff of DIET &amp; other R.Ps.</li>
      <li>To help DRU in developing low cost teaching aids.</li>
      <li>To maintain following.
          <ul>
            <li>All A.V equipment of the institute.</li>
            <li>Computer lab.</li>
            <li>A library of educational video/audio cassettes.</li>
            <li>To lend slides, cassettes and films to institutions having playing/projection facilities.</li>
            <li>To liaise with nearby Radio station for arranging educational broadcasts suitable for elementary school children, teachers, AE/STC learners etc of the district.</li>
            <li>To conduct appropriate in-service programme for teachers in the area of ET.</li>
            <li>To provide ET related inputs into all other programmes/activities of the institutions.</li>
          </ul>
      </li>
    </ol>
  ` },
  { id: 'cmde', group: 'Branches of DIET', title: 'Curriculum and Material Development and Evaluation (CMDE)', html: `
    <ol>
      <li>To adapt existing items &amp; develop new items of the following kinds so that they suit local circumstances &amp; can be used in elementary education and elementary teacher education programmes.</li>
      <li>Curricular units: - New locally relevant unit could be developed for the district in various subject to supplement the generally prescribed curricula. Such units may pertain to topics like local geography, folk lore, legend customs, forests, flora and fauna, fairs and festival, demography, geology, minerals, agriculture, industry, service occupation folk art, handicrafts, communities and tribes, institution etc.</li>
      <li>Teaching learning for general as well as locally developed curricular units _ especially primers for classes I &amp; II in tribal languages in districts having substantial tribal population.</li>
      <li>Techniques and guidelines for continuous and summative learner-evaluation.</li>
      <li>Most of the adaptation/development work as above would be done through workshops involving other concerned faculty, institution, experts, teacher and instructors.</li>
      <li>To help DRU in development work as above for adult and non formal education.</li>
      <li>To conduct workshops for the adaptation/development work mentioned in (1) above, as also in-service programme relating to CMDE.</li>
      <li>To provide CMDE related inputs in to all other programmes/activities of the institute, e.g. pre-service and in service programme for teachers, training programmes for STC/AE personnel, field interaction activities, Action Research.</li>
      <li>Evaluative tests have been devised to test such works –study skills as map reading, finding topics in reference book, using tables of contents and reading charts, graphs or tables.</li>
      <li>A variety of techniques of appraisal, such as achievement, attitude, personality and character tests including also are rating scales, questionnaires, judgment scales of products, interviews, controlled observation techniques, sociometric techniques and anecdotal records.</li>
    </ol>
  ` },
  { id: 'work-experience', group: 'Branches of DIET', title: 'Work Experience (WE)', html: `
    <ol>
      <li>To identify locally relevant WE areas, and in cooperation with concerned nodal branches, to develop simple curricular units, teaching learning material, low cost teaching aids and evaluation tools/techniques.</li>
      <li>To help educational authorities and elementary schools/STC/AE centers is planned.</li>
      <li>Introduction of WORK EXPERIENCE activities in such schools/centers.</li>
      <li>To provide WE related inputs into all other programmes and activities of the institute.</li>
      <li>To organize activities for cleanliness and development of the institute campus roads, playgrounds, lawns, gardens, etc. and its surroundings and for basic maintenance of institute furniture and other properties.</li>
      <li>To organize community service activities and study visits to work centers as part of training programmes and to promote such activities on extracurricular basis.</li>
      <li>To maintain workshop/farm/garden for WE activities.</li>
      <li>To promote work related hobbies among trainees of the institute.</li>
    </ol>
  ` },
  { id: 'contact', group: 'Contact and links', title: 'Contact Us', html: `
    <p><strong>Principal,</strong><br>District Institute of Education &amp; Training,<br>Chamba at Saru, District Chamba,<br>Himachal Pradesh 176314</p>
    <h3>Contact Numbers:</h3>
    <p>Office Phone Number: <a href="tel:+911899232025">01899 232025</a><br>Fax No : 01899 232214<br>E-mail Address : <a href="mailto:ssachambahp@gmail.com">ssachambahp@gmail.com</a></p>
    <h3>How to reach</h3>
    <p><strong>Nearest Railway Station :</strong><br>Pathankot (Distance 110 km from the Institution)</p>
    <p><strong>Nearest Airport :</strong><br>Pathankot Airport (Distance 110 km from the Institution),<br>Jammu Airport (Distance 220 km from the institution)<br>Amritsar Airport (Distance 220 km from the institution)<br>Gaggal Airport (Distance 133 km from the institution)</p>
    <p><strong>Nearest Town:</strong><br>Chamba Town (Distance 11 km from the Institution)</p>
    <p><a href="https://goo.gl/maps/tsR24EGT7ityyXQTA" target="_blank" rel="noopener noreferrer">Location on Google Map</a></p>
  ` },
  { id: 'links', group: 'Contact and links', title: 'Useful Links', html: `
    <ul>
      <li><a href="https://ncte.gov.in/Website/Index.aspx" target="_blank" rel="noopener noreferrer">National Council for Teacher Education Website</a></li>
      <li><a href="https://himachal.nic.in/index.php?lang=1&amp;dpt_id=16" target="_blank" rel="noopener noreferrer">Department of Elementary Education (Himachal Pradesh)</a></li>
      <li><a href="http://education.hp.gov.in" target="_blank" rel="noopener noreferrer">Department of Higher Education (Himachal Pradesh)</a></li>
    </ul>
  ` }
];

function sitePageFromAddress() {
  const id = (location.hash.match(/^#about\/([\w-]+)$/) || [])[1];
  return SITE_PAGES.find(function(p) { return p.id === id; }) || null;
}

function renderSitePage() {
  const host = document.getElementById('aboutPages');
  const page = sitePageFromAddress();
  if (page) {
    const near = SITE_PAGES.filter(function(p) { return p.group === page.group && p !== page; });
    host.innerHTML = '<a class="backlink" href="#about">About DIET</a>' +
      '<article class="sitepage"><h2 id="aboutTitle" tabindex="-1">' + page.title + '</h2>' + page.html + '</article>' +
      (near.length ? '<h3 class="sitegroup">' + page.group + '</h3>' + sitePageList(near) : '');
  } else {
    host.innerHTML = '<h2 id="aboutTitle" tabindex="-1">About DIET</h2>' +
      '<p class="moresub">District Institute of Education and Training, Chamba (H.P.)</p>' +
      SITE_GROUPS.map(function(g) {
        const list = SITE_PAGES.filter(function(p) { return p.group === g; });
        return list.length ? '<h3 class="sitegroup">' + g + '</h3>' + sitePageList(list) : '';
      }).join('');
  }
  document.title = page ? document.getElementById('aboutTitle').textContent + ' · DIET Chamba' : 'About DIET · DIET Chamba';
}

function sitePageList(list) {
  return '<div class="sitelist">' + list.map(function(p) {
    return '<a class="moreitem" href="#about/' + p.id + '"><span>' + p.title + '</span></a>';
  }).join('') + '</div>';
}
