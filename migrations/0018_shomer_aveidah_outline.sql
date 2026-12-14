-- Publish only the requested study title and chapter titles, with no attributed author or textual content.
-- Stable IDs; if a topic with the same title already exists, do not create a duplicate.
INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at)
 SELECT 'shomer-aveidah','topic',NULL,'shomer-aveidah',COALESCE((SELECT MAX(rank)+10 FROM study_nodes WHERE kind='topic'),0),'{"title":"גדרי שמירת אבידה וחיובי המוצא","intro":"","discussionMode":"open"}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE NOT EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah' OR (kind='topic' AND trim(json_extract(payload,'$.title'))='גדרי שמירת אבידה וחיובי המוצא'));
INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at)
 SELECT 'shomer-aveidah-chapter-1','chapter','shomer-aveidah','shomer-aveidah',0,'{"title":"יסוד חיוב השמירה","intro":"","secondary":false}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah' AND kind='topic' AND json_extract(payload,'$.title')='גדרי שמירת אבידה וחיובי המוצא')
 AND NOT EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah-chapter-1' OR (parent_id='shomer-aveidah' AND kind='chapter' AND trim(json_extract(payload,'$.title'))='יסוד חיוב השמירה'));
INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at)
 SELECT 'shomer-aveidah-chapter-2','chapter','shomer-aveidah','shomer-aveidah',10,'{"title":"דין שומר אבידה","intro":"","secondary":false}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah' AND kind='topic' AND json_extract(payload,'$.title')='גדרי שמירת אבידה וחיובי המוצא')
 AND NOT EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah-chapter-2' OR (parent_id='shomer-aveidah' AND kind='chapter' AND trim(json_extract(payload,'$.title'))='דין שומר אבידה'));
INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at)
 SELECT 'shomer-aveidah-chapter-3','chapter','shomer-aveidah','shomer-aveidah',20,'{"title":"פרוטה דרב יוסף","intro":"","secondary":false}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah' AND kind='topic' AND json_extract(payload,'$.title')='גדרי שמירת אבידה וחיובי המוצא')
 AND NOT EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah-chapter-3' OR (parent_id='shomer-aveidah' AND kind='chapter' AND trim(json_extract(payload,'$.title'))='פרוטה דרב יוסף'));
INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at)
 SELECT 'shomer-aveidah-chapter-4','chapter','shomer-aveidah','shomer-aveidah',30,'{"title":"חובת הטיפול באבידה","intro":"","secondary":false}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah' AND kind='topic' AND json_extract(payload,'$.title')='גדרי שמירת אבידה וחיובי המוצא')
 AND NOT EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah-chapter-4' OR (parent_id='shomer-aveidah' AND kind='chapter' AND trim(json_extract(payload,'$.title'))='חובת הטיפול באבידה'));
INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at)
 SELECT 'shomer-aveidah-chapter-5','chapter','shomer-aveidah','shomer-aveidah',40,'{"title":"חיובי האחריות","intro":"","secondary":false}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah' AND kind='topic' AND json_extract(payload,'$.title')='גדרי שמירת אבידה וחיובי המוצא')
 AND NOT EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah-chapter-5' OR (parent_id='shomer-aveidah' AND kind='chapter' AND trim(json_extract(payload,'$.title'))='חיובי האחריות'));
INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at)
 SELECT 'shomer-aveidah-chapter-6','chapter','shomer-aveidah','shomer-aveidah',50,'{"title":"גמר חיובי השמירה","intro":"","secondary":false}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah' AND kind='topic' AND json_extract(payload,'$.title')='גדרי שמירת אבידה וחיובי המוצא')
 AND NOT EXISTS(SELECT 1 FROM study_nodes WHERE id='shomer-aveidah-chapter-6' OR (parent_id='shomer-aveidah' AND kind='chapter' AND trim(json_extract(payload,'$.title'))='גמר חיובי השמירה'));
